import logging
import os
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from functools import partial
from typing import Annotated
from uuid import UUID

import psycopg
from anyio import CapacityLimiter, to_thread
from fastapi import BackgroundTasks, FastAPI, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

import captures
import store
import telemetry
from contracts import ConfirmExport, NewCheckout, Observation, PlaceOrder, Verdict
from explain import explain
from export import build_case
from worker import catch_up

log = logging.getLogger("uvicorn.error")

# Which local build this is. Read once, then removed from the environment.
_fixture = os.environ.pop("FIXTURE", "none")
_release = os.environ.pop("RELEASE_ID", "local")

# The hosted site has no worker process, so it reviews when someone looks.
_review_on_read = os.environ.get("REVIEW_ON_READ") == "1"

# Evidence work waits for its own few threads, never for the ones that sell.
_evidence_threads = CapacityLimiter(store.EVIDENCE_CONNECTIONS)
_parsing = CapacityLimiter(1)
_asking = CapacityLimiter(2)


async def aside[T](work: Callable[..., T], *args: object) -> T:
    return await to_thread.run_sync(partial(work, *args), limiter=_evidence_threads)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    with store.shop, store.evidence:
        yield
    telemetry.flush()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


# Errors


def error(status: int, code: str) -> JSONResponse:
    return JSONResponse({"error": code}, status)


def on(exception: type[Exception], status: int, code: str) -> None:
    app.add_exception_handler(exception, lambda _request, _exc: error(status, code))


on(store.NotFound, 404, "not_found")
on(captures.BadCapture, 422, "invalid_capture")
on(captures.TooLarge, 413, "too_large")
on(RequestValidationError, 422, "invalid_body")
on(psycopg.OperationalError, 503, "db_unavailable")
app.add_exception_handler(store.Conflict, lambda _request, exc: error(409, str(exc)))


@app.exception_handler(HTTPException)
def http_error(_request: Request, exc: HTTPException) -> JSONResponse:
    codes = {400: "invalid_body", 404: "not_found", 405: "method_not_allowed"}
    return error(exc.status_code, codes.get(exc.status_code, "request_failed"))


# Checkout


@app.get("/api/health")
def health() -> dict:
    store.ready()
    return {"db": "ready"}


@app.post("/api/checkouts", status_code=201)
def create_checkout(body: NewCheckout) -> dict:
    return store.create_checkout(body.session_id, _release)


@app.post("/api/checkouts/{checkout_id}/orders")
def place_order(
    checkout_id: UUID, body: PlaceOrder, response: Response, after: BackgroundTasks
) -> dict:
    with (
        telemetry.span("place order", checkout_id=checkout_id, attempt_id=body.attempt_id) as trace_id,
        telemetry.span("save order", checkout_id=checkout_id),
    ):
        response.status_code, reply = store.place_order(checkout_id, body, _fixture)
    # Runs once the reply is sent, so the shopper never waits for it.
    after.add_task(record_attempt, checkout_id, body, response.status_code, trace_id)
    return reply


async def record_attempt(checkout_id: UUID, body: PlaceOrder, status: int, trace_id: str) -> None:
    try:
        await aside(store.record_server, checkout_id, body, status, trace_id)
    except (psycopg.Error, store.Conflict) as exc:
        log.warning("attempt not recorded: %s", type(exc).__name__)


@app.post("/api/checkouts/{checkout_id}/observations", status_code=201)
async def observe(checkout_id: UUID, body: Observation, response: Response) -> dict:
    if not await aside(store.record_browser, checkout_id, body):
        response.status_code = 200
    return {"accepted": True}


# Review


@app.get("/api/checkouts/{checkout_id}/review")
async def review(checkout_id: UUID, response: Response) -> dict:
    found = await aside(store.read_review, checkout_id)
    if _review_on_read and found["state"] == "pending":
        await aside(catch_up)
        found = await aside(store.read_review, checkout_id)
    if found["state"] == "pending":
        response.status_code = 202
    return found


@app.get("/api/reviews")
async def reviews(
    limit: Annotated[int, Query(ge=1, le=50)] = 25,
    after: Annotated[str | None, Query(max_length=200)] = None,
    verdict: Verdict | None = None,
):
    if _review_on_read:
        await aside(catch_up)
    try:
        return await aside(store.list_reviews, limit, after, verdict)
    except ValueError:
        return error(422, "invalid_cursor")


@app.post("/api/checkouts/{checkout_id}/export")
async def export(checkout_id: UUID, body: ConfirmExport) -> dict:
    return build_case(await aside(store.read_review, checkout_id), body.expected_paise)


@app.post("/api/checkouts/{checkout_id}/explain")
async def explain_review(checkout_id: UUID) -> dict:
    found = await aside(store.read_review, checkout_id)
    return await to_thread.run_sync(explain, found, limiter=_asking)


# Replay


@app.put("/api/checkouts/{checkout_id}/capture", status_code=201)
async def save_capture(checkout_id: UUID, request: Request, response: Response) -> dict:
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > captures.MAX_GZIP:
            raise captures.TooLarge
    data = bytes(body)
    await to_thread.run_sync(captures.check, data, limiter=_parsing)
    if not await aside(store.save_capture, checkout_id, data):
        response.status_code = 200
    return {"stored": True}


@app.get("/api/checkouts/{checkout_id}/capture")
async def read_capture(checkout_id: UUID) -> Response:
    return Response(await aside(store.read_capture, checkout_id), media_type="application/gzip")
