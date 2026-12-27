import logging
import os
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Annotated
from uuid import UUID

import psycopg
from fastapi import FastAPI, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

import captures
import store
import telemetry
from contracts import ConfirmExport, NewCheckout, Observation, PlaceOrder, Verdict
from export import build_case

log = logging.getLogger("uvicorn.error")

# Which local build this is. Read once, then removed from the environment.
_fixture = os.environ.pop("FIXTURE", "none")
_release = os.environ.pop("RELEASE_ID", "local")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    with store.pool:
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
def place_order(checkout_id: UUID, body: PlaceOrder, response: Response) -> dict:
    ids = {"checkout_id": checkout_id, "attempt_id": body.attempt_id}
    with telemetry.span("place order", **ids) as trace_id:
        _keep(lambda: store.record_server(checkout_id, body, "request", trace_id))
        try:
            with telemetry.span("save order", **ids):
                status, reply = store.place_order(checkout_id, body, _fixture)
        except store.Conflict as exc:
            status, reply = 409, {"error": str(exc)}
        _keep(lambda: store.record_server(checkout_id, body, "response", trace_id, status))
    response.status_code = status
    return reply


def _keep(record: Callable[[], None]) -> None:
    """Record evidence if possible. Losing it must never fail the order."""
    try:
        record()
    except (psycopg.Error, store.Conflict, store.NotFound) as exc:
        log.warning("evidence not recorded: %s", type(exc).__name__)


@app.post("/api/checkouts/{checkout_id}/observations", status_code=201)
def observe(checkout_id: UUID, body: Observation, response: Response) -> dict:
    if not store.record_browser(checkout_id, body):
        response.status_code = 200
    return {"accepted": True}


# Review


@app.get("/api/checkouts/{checkout_id}/review")
def review(checkout_id: UUID, response: Response) -> dict:
    found = store.read_review(checkout_id)
    if found["state"] == "pending":
        response.status_code = 202
    return found


@app.get("/api/reviews")
def reviews(
    limit: Annotated[int, Query(ge=1, le=50)] = 25,
    after: Annotated[str | None, Query(max_length=200)] = None,
    verdict: Verdict | None = None,
):
    try:
        return store.list_reviews(limit, after, verdict)
    except ValueError:
        return error(422, "invalid_cursor")


@app.post("/api/checkouts/{checkout_id}/export")
def export(checkout_id: UUID, body: ConfirmExport) -> dict:
    return build_case(store.read_review(checkout_id), body.expected_paise)


# Replay


@app.put("/api/checkouts/{checkout_id}/capture", status_code=201)
async def save_capture(checkout_id: UUID, request: Request, response: Response) -> dict:
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > captures.MAX_GZIP:
            raise captures.TooLarge
    data = bytes(body)
    await run_in_threadpool(captures.check, data)
    if not await run_in_threadpool(store.save_capture, checkout_id, data):
        response.status_code = 200
    return {"stored": True}


@app.get("/api/checkouts/{checkout_id}/capture")
def read_capture(checkout_id: UUID) -> Response:
    return Response(store.read_capture(checkout_id), media_type="application/gzip")
