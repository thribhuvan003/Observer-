"""All SQL lives here."""
import os
from uuid import UUID, uuid4

import psycopg
from psycopg.rows import dict_row

from contracts import PlaceOrder, Result, Submit
from judge import Attempt, Evidence, Order

ITEM_PAISE = 99_900
COUPON_PAISE = 20_000


class Conflict(Exception):
    pass


class NotFound(Exception):
    pass


def connect() -> psycopg.Connection:
    return psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=3, row_factory=dict_row)


def ready() -> None:
    with connect() as db:
        db.execute("SELECT 1 FROM checkouts LIMIT 1")


def create_checkout(session_id: UUID, release: str) -> dict:
    with connect() as db:
        return db.execute(
            """INSERT INTO checkouts (id, session_id, quote_id, quoted_paise, release)
               VALUES (%s, %s, %s, %s, %s) RETURNING id, quote_id, quoted_paise""",
            (uuid4(), session_id, uuid4(), ITEM_PAISE - COUPON_PAISE, release),
        ).fetchone()


def _lock_checkout(db: psycopg.Connection, checkout_id: UUID) -> dict:
    row = db.execute(
        "SELECT quote_id, quoted_paise, phase FROM checkouts WHERE id = %s FOR UPDATE",
        (checkout_id,),
    ).fetchone()
    if row is None:
        raise NotFound
    return row


def _check_seq(db: psycopg.Connection, checkout_id: UUID, attempt_id: UUID, seq: int) -> None:
    """One attempt has one number, and one number belongs to one attempt."""
    clash = db.execute(
        """SELECT 1 FROM observations
           WHERE checkout_id = %s AND (attempt_id = %s) <> (seq = %s) LIMIT 1""",
        (checkout_id, attempt_id, seq),
    ).fetchone()
    if clash:
        raise Conflict("attempt_conflict")


def place_order(checkout_id: UUID, body: PlaceOrder, drop_coupon: bool) -> tuple[dict, bool]:
    """Return the receipt and whether this call created the order."""
    with connect() as db:
        checkout = _lock_checkout(db, checkout_id)
        if checkout["quote_id"] != body.quote_id:
            raise Conflict("quote_conflict")
        _check_seq(db, checkout_id, body.attempt_id, body.seq)
        existing = db.execute(
            "SELECT id, checkout_id FROM orders WHERE checkout_id = %s", (checkout_id,)
        ).fetchone()
        if existing:
            return existing, False
        if checkout["phase"] == "closed":
            raise Conflict("checkout_closed")
        # The planted fault: this build forgets the coupon when it saves.
        total = checkout["quoted_paise"] + (COUPON_PAISE if drop_coupon else 0)
        order = db.execute(
            """INSERT INTO orders (id, checkout_id, creator_attempt_id, total_paise)
               VALUES (%s, %s, %s, %s) RETURNING id, checkout_id""",
            (uuid4(), checkout_id, body.attempt_id, total),
        ).fetchone()
        db.execute(
            "UPDATE checkouts SET phase = 'closed', closed_at = now() WHERE id = %s",
            (checkout_id,),
        )
        return order, True


def record_response(checkout_id: UUID, attempt_id: UUID, seq: int, status: int) -> None:
    """Keep the first status sent for this attempt. Runs after the order commits."""
    with connect() as db:
        db.execute(
            """INSERT INTO observations
                 (event_id, checkout_id, attempt_id, seq, kind, http_status)
               VALUES (%s, %s, %s, %s, 'response', %s)
               ON CONFLICT (checkout_id, attempt_id, kind) DO NOTHING""",
            (uuid4(), checkout_id, attempt_id, seq, status),
        )


def record_observation(checkout_id: UUID, body: Submit | Result) -> bool:
    """Return True if stored, False for an exact repeat."""
    amount = body.amount_paise if isinstance(body, Submit) else None
    outcome = body.outcome if isinstance(body, Result) else None
    event = {
        "checkout_id": checkout_id,
        "attempt_id": body.attempt_id,
        "seq": body.seq,
        "kind": body.kind,
        "amount_paise": amount,
        "outcome": outcome,
    }
    with connect() as db:
        _lock_checkout(db, checkout_id)
        seen = db.execute(
            """SELECT checkout_id, attempt_id, seq, kind, amount_paise, outcome
               FROM observations WHERE event_id = %s""",
            (body.event_id,),
        ).fetchone()
        if seen:
            if seen == event:
                return False
            raise Conflict("event_conflict")
        _check_seq(db, checkout_id, body.attempt_id, body.seq)
        try:
            db.execute(
                """INSERT INTO observations
                     (event_id, checkout_id, attempt_id, seq, kind, amount_paise, outcome)
                   VALUES (%s, %s, %s, %s, %s, %s, %s)""",
                (body.event_id, *event.values()),
            )
        except psycopg.errors.UniqueViolation:
            raise Conflict("event_conflict") from None
    return True


def read_evidence(checkout_id: UUID) -> tuple[Evidence, dict[UUID, int | None]]:
    """Read one committed snapshot, plus the HTTP status of each attempt."""
    with connect() as db:
        db.isolation_level = psycopg.IsolationLevel.REPEATABLE_READ
        db.read_only = True
        checkout = db.execute(
            """SELECT c.phase, o.creator_attempt_id, o.total_paise
               FROM checkouts c LEFT JOIN orders o ON o.checkout_id = c.id
               WHERE c.id = %s""",
            (checkout_id,),
        ).fetchone()
        if checkout is None:
            raise NotFound
        rows = db.execute(
            """SELECT attempt_id, seq,
                      max(amount_paise) FILTER (WHERE kind = 'submit') AS shown_paise,
                      max(outcome) FILTER (WHERE kind = 'result') AS outcome,
                      max(http_status) FILTER (WHERE kind = 'response') AS http_status
               FROM observations WHERE checkout_id = %s
               GROUP BY attempt_id, seq ORDER BY seq""",
            (checkout_id,),
        ).fetchall()
    order = None
    if checkout["total_paise"] is not None:
        order = Order(checkout["creator_attempt_id"], checkout["total_paise"])
    attempts = tuple(
        Attempt(r["attempt_id"], r["seq"], r["shown_paise"], r["outcome"]) for r in rows
    )
    evidence = Evidence(checkout["phase"] == "closed", order, attempts)
    return evidence, {r["attempt_id"]: r["http_status"] for r in rows}
