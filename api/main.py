import logging
import os
from uuid import UUID

import psycopg
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

import judge
import store
from contracts import NewCheckout, Observation, PlaceOrder

log = logging.getLogger("uvicorn.error")

# Read once, then removed, so nothing else in this process can look it up.
_drop_coupon = os.environ.pop("FIXTURE_DROP_COUPON", "0") == "1"
_release = os.environ.pop("RELEASE_ID", "local")

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


def error(status: int, code: str) -> JSONResponse:
    return JSONResponse({"error": code}, status)


app.add_exception_handler(store.NotFound, lambda _r, _e: error(404, "not_found"))
app.add_exception_handler(store.Conflict, lambda _r, e: error(409, str(e)))
app.add_exception_handler(RequestValidationError, lambda _r, _e: error(422, "invalid_body"))
app.add_exception_handler(psycopg.OperationalError, lambda _r, _e: error(503, "db_unavailable"))


@app.exception_handler(HTTPException)
def http_error(_request: Request, exc: HTTPException) -> JSONResponse:
    codes = {400: "invalid_body", 404: "not_found", 405: "method_not_allowed"}
    return error(exc.status_code, codes.get(exc.status_code, "request_failed"))


@app.get("/api/health")
def health() -> dict:
    store.ready()
    return {"db": "ready"}


@app.post("/api/checkouts", status_code=201)
def create_checkout(body: NewCheckout) -> dict:
    return store.create_checkout(body.session_id, _release)


@app.post("/api/checkouts/{checkout_id}/orders", status_code=201)
def place_order(checkout_id: UUID, body: PlaceOrder, response: Response) -> dict:
    receipt, created = store.place_order(checkout_id, body, _drop_coupon)
    response.status_code = 201 if created else 200
    try:
        store.record_response(checkout_id, body.attempt_id, body.seq, response.status_code)
    except psycopg.Error as exc:
        # The order is already saved. Losing evidence must not fail it.
        log.warning("response not recorded: %s", type(exc).__name__)
    return receipt


@app.post("/api/checkouts/{checkout_id}/observations", status_code=201)
def observe(checkout_id: UUID, body: Observation, response: Response) -> dict:
    stored = store.record_observation(checkout_id, body)
    response.status_code = 201 if stored else 200
    return {"accepted": True}


@app.get("/api/checkouts/{checkout_id}/review")
def review(checkout_id: UUID) -> dict:
    evidence, statuses = store.read_evidence(checkout_id)
    decision = judge.decide(evidence)
    return {
        "checkout_id": checkout_id,
        "state": "ready",
        "verdict": decision.verdict,
        "shown_paise": decision.shown_paise,
        "saved_paise": evidence.order.total_paise if evidence.order else None,
        "reasons": decision.reasons,
        "attempts": [
            {
                "seq": a.seq,
                "attempt_id": a.attempt_id,
                "http_status": statuses[a.attempt_id],
                "outcome": a.outcome,
                "trace_id": None,
            }
            for a in evidence.attempts
        ],
        "capture": "absent",
        "revision": 1,
    }
