"""All SQL lives here."""
import base64
import binascii
import os
from datetime import datetime
from uuid import UUID, uuid4

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from contracts import AttemptBody, PlaceOrder, Result, Submit
from judge import Attempt, Decision, Evidence, Order

ITEM_PAISE = 99_900
COUPON_PAISE = 20_000

pool = ConnectionPool(
    os.environ["DATABASE_URL"],
    min_size=2,
    max_size=10,
    timeout=3,
    open=False,
    kwargs={
        "row_factory": dict_row,
        # A stuck query must not hold up a checkout.
        "options": "-c statement_timeout=5000 -c idle_in_transaction_session_timeout=5000",
    },
)


class Conflict(Exception):
    pass


class NotFound(Exception):
    pass


def ready() -> None:
    with pool.connection() as db:
        db.execute("SELECT 1 FROM reviews LIMIT 1")


# Writing


def create_checkout(session_id: UUID, release: str) -> dict:
    with pool.connection() as db:
        checkout = db.execute(
            """INSERT INTO checkouts (id, session_id, quote_id, quoted_paise, release)
               VALUES (%s, %s, %s, %s, %s) RETURNING id, quote_id, quoted_paise""",
            (uuid4(), session_id, uuid4(), ITEM_PAISE - COUPON_PAISE, release),
        ).fetchone()
        db.execute("INSERT INTO reviews (checkout_id) VALUES (%s)", (checkout["id"],))
        return checkout


def _lock_checkout(db: psycopg.Connection, checkout_id: UUID) -> dict:
    row = db.execute(
        "SELECT quote_id, quoted_paise, phase FROM checkouts WHERE id = %s FOR UPDATE",
        (checkout_id,),
    ).fetchone()
    if row is None:
        raise NotFound
    return row


def _request_review(db: psycopg.Connection, checkout_id: UUID) -> None:
    """Mark the review out of date, in the same transaction as the change."""
    db.execute(
        """INSERT INTO reviews (checkout_id) VALUES (%s) ON CONFLICT (checkout_id)
           DO UPDATE SET requested = reviews.requested + 1, due_at = now()""",
        (checkout_id,),
    )


def _check_seq(db: psycopg.Connection, checkout_id: UUID, body: AttemptBody) -> None:
    """One attempt has one number, and one number belongs to one attempt."""
    clash = db.execute(
        """SELECT 1 FROM observations
           WHERE checkout_id = %s AND (attempt_id = %s) <> (seq = %s) LIMIT 1""",
        (checkout_id, body.attempt_id, body.seq),
    ).fetchone()
    if clash:
        raise Conflict("attempt_conflict")


def place_order(checkout_id: UUID, body: PlaceOrder, fixture: str) -> tuple[int, dict]:
    """Save at most one order for a checkout. Return the HTTP status and body."""
    with pool.connection() as db:
        checkout = _lock_checkout(db, checkout_id)
        if checkout["quote_id"] != body.quote_id:
            raise Conflict("quote_conflict")
        _check_seq(db, checkout_id, body)
        existing = db.execute(
            "SELECT id, checkout_id FROM orders WHERE checkout_id = %s", (checkout_id,)
        ).fetchone()
        if existing:
            return 200, existing
        if checkout["phase"] == "closed":
            raise Conflict("checkout_closed")

        if fixture == "reject":
            status, reply = 409, {"error": "order_rejected"}
        else:
            # The planted fault: this build forgets the coupon when it saves.
            forgotten = COUPON_PAISE if fixture == "drop_coupon" else 0
            status, reply = 201, db.execute(
                """INSERT INTO orders (id, checkout_id, creator_attempt_id, total_paise)
                   VALUES (%s, %s, %s, %s) RETURNING id, checkout_id""",
                (uuid4(), checkout_id, body.attempt_id, checkout["quoted_paise"] + forgotten),
            ).fetchone()
        db.execute(
            "UPDATE checkouts SET phase = 'closed', closed_at = now() WHERE id = %s",
            (checkout_id,),
        )
        _request_review(db, checkout_id)
        return status, reply


def record_server(
    checkout_id: UUID, body: AttemptBody, kind: str, trace_id: str, status: int | None = None
) -> None:
    """Keep the first request and first response seen for an attempt."""
    with pool.connection() as db:
        _lock_checkout(db, checkout_id)
        _check_seq(db, checkout_id, body)
        added = db.execute(
            """INSERT INTO observations
                 (event_id, checkout_id, attempt_id, seq, kind, http_status, trace_id)
               VALUES (%s, %s, %s, %s, %s, %s, %s)
               ON CONFLICT (checkout_id, attempt_id, kind) DO NOTHING""",
            (uuid4(), checkout_id, body.attempt_id, body.seq, kind, status, trace_id),
        )
        if added.rowcount:
            _request_review(db, checkout_id)


def record_browser(checkout_id: UUID, body: Submit | Result) -> bool:
    """Return True if stored, False for an exact repeat."""
    event = {
        "checkout_id": checkout_id,
        "attempt_id": body.attempt_id,
        "seq": body.seq,
        "kind": body.kind,
        "amount_paise": body.amount_paise if isinstance(body, Submit) else None,
        "outcome": body.outcome if isinstance(body, Result) else None,
    }
    with pool.connection() as db:
        _lock_checkout(db, checkout_id)
        seen = db.execute(
            """SELECT checkout_id, attempt_id, seq, kind, amount_paise, outcome
               FROM observations WHERE event_id = %s""",
            (body.event_id,),
        ).fetchone()
        if seen == event:
            return False
        if seen:
            raise Conflict("event_conflict")
        _check_seq(db, checkout_id, body)
        try:
            db.execute(
                """INSERT INTO observations
                     (event_id, checkout_id, attempt_id, seq, kind, amount_paise, outcome)
                   VALUES (%s, %s, %s, %s, %s, %s, %s)""",
                (body.event_id, *event.values()),
            )
        except psycopg.errors.UniqueViolation:
            raise Conflict("event_conflict") from None
        _request_review(db, checkout_id)
    return True


# Reviewing


def claim_review(db: psycopg.Connection) -> UUID | None:
    """Lock one outdated review. Other workers skip it."""
    row = db.execute(
        """SELECT checkout_id FROM reviews
           WHERE requested > completed AND due_at <= now()
           ORDER BY due_at, checkout_id LIMIT 1 FOR UPDATE SKIP LOCKED"""
    ).fetchone()
    return row and row["checkout_id"]


def finish_review(db: psycopg.Connection, checkout_id: UUID, decision: Decision) -> None:
    db.execute(
        """UPDATE reviews SET verdict = %s, reasons = %s, completed = requested, checked_at = now()
           WHERE checkout_id = %s""",
        (decision.verdict, list(decision.reasons), checkout_id),
    )


def read_evidence(db: psycopg.Connection, checkout_id: UUID) -> Evidence:
    """Everything the judge may see. Release and build are left out on purpose."""
    row = db.execute(
        """SELECT c.phase, o.creator_attempt_id, o.total_paise, coalesce(a.list, '[]') AS attempts
           FROM checkouts c
           LEFT JOIN orders o ON o.checkout_id = c.id
           LEFT JOIN LATERAL (
             SELECT jsonb_agg(g) AS list FROM (
               SELECT attempt_id, seq,
                      max(amount_paise) FILTER (WHERE kind = 'submit') AS shown_paise,
                      max(outcome) FILTER (WHERE kind = 'result') AS outcome
               FROM observations WHERE checkout_id = c.id GROUP BY attempt_id, seq
             ) g
           ) a ON true
           WHERE c.id = %s""",
        (checkout_id,),
    ).fetchone()
    if row is None:
        raise NotFound
    order = None
    if row["total_paise"] is not None:
        order = Order(row["creator_attempt_id"], row["total_paise"])
    attempts = tuple(
        Attempt(UUID(a["attempt_id"]), a["seq"], a["shown_paise"], a["outcome"])
        for a in row["attempts"]
    )
    return Evidence(row["phase"] == "closed", order, attempts)


# Reading

# The total shown on the attempt that made the order, or on the last attempt.
_SUMMARY = """
  SELECT c.id AS checkout_id, c.created_at, c.release, r.reasons, r.requested AS revision,
         CASE WHEN r.requested = r.completed THEN r.verdict END AS verdict,
         o.total_paise AS saved_paise, s.amount_paise AS shown_paise,
         EXISTS (SELECT 1 FROM captures WHERE checkout_id = c.id) AS captured
  FROM checkouts c
  JOIN reviews r ON r.checkout_id = c.id
  LEFT JOIN orders o ON o.checkout_id = c.id
  LEFT JOIN LATERAL (
    SELECT max(amount_paise) AS amount_paise FROM observations
    WHERE checkout_id = c.id AND attempt_id = coalesce(o.creator_attempt_id, (
      SELECT attempt_id FROM observations WHERE checkout_id = c.id ORDER BY seq DESC LIMIT 1))
  ) s ON true
"""


def _present(row: dict) -> dict:
    pending = row["verdict"] is None
    return {
        "checkout_id": row["checkout_id"],
        "created_at": row["created_at"],
        "release": row["release"],
        "state": "pending" if pending else "ready",
        "verdict": row["verdict"],
        "shown_paise": row["shown_paise"],
        "saved_paise": row["saved_paise"],
        "reasons": [] if pending else row["reasons"],
        "capture": "stored" if row["captured"] else "absent",
        "revision": row["revision"],
    }


def read_review(checkout_id: UUID) -> dict:
    with pool.connection() as db:
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        row = db.execute(_SUMMARY + "WHERE c.id = %s", (checkout_id,)).fetchone()
        if row is None:
            raise NotFound
        attempts = db.execute(
            """SELECT seq, attempt_id, max(amount_paise) AS shown_paise,
                      max(http_status) AS http_status, max(outcome) AS outcome,
                      max(trace_id) AS trace_id
               FROM observations WHERE checkout_id = %s
               GROUP BY seq, attempt_id ORDER BY seq""",
            (checkout_id,),
        ).fetchall()
    return _present(row) | {"attempts": attempts}


def list_reviews(limit: int, after: str | None, verdict: str | None) -> dict:
    where, values = ["true"], []
    if verdict:
        where.append("r.requested = r.completed AND r.verdict = %s")
        values.append(verdict)
    if after:
        where.append("(c.created_at, c.id) < (%s, %s)")
        values += _read_cursor(after)
    query = f"{_SUMMARY} WHERE {' AND '.join(where)} ORDER BY c.created_at DESC, c.id DESC LIMIT %s"
    with pool.connection() as db:
        rows = db.execute(query, (*values, limit + 1)).fetchall()
    items = [_present(row) for row in rows[:limit]]
    more = len(rows) > limit
    return {"items": items, "next": _write_cursor(items[-1]) if more else None}


def _write_cursor(item: dict) -> str:
    text = f"{item['created_at'].isoformat()}|{item['checkout_id']}"
    return base64.urlsafe_b64encode(text.encode()).decode()


def _read_cursor(cursor: str) -> tuple[datetime, UUID]:
    try:
        created_at, checkout_id = base64.urlsafe_b64decode(cursor).decode().split("|")
        return datetime.fromisoformat(created_at), UUID(checkout_id)
    except (ValueError, binascii.Error):
        raise ValueError("cursor") from None


# Replays


def save_capture(checkout_id: UUID, body: bytes) -> bool:
    """Return True if stored, False for the same bytes again."""
    with pool.connection() as db:
        _lock_checkout(db, checkout_id)
        added = db.execute(
            """INSERT INTO captures (checkout_id, format_version, body_gzip) VALUES (%s, 1, %s)
               ON CONFLICT (checkout_id) DO NOTHING""",
            (checkout_id, body),
        )
        if added.rowcount:
            return True
    if read_capture(checkout_id) != body:
        raise Conflict("capture_conflict")
    return False


def read_capture(checkout_id: UUID) -> bytes:
    with pool.connection() as db:
        row = db.execute(
            "SELECT body_gzip FROM captures WHERE checkout_id = %s", (checkout_id,)
        ).fetchone()
    if row is None:
        raise NotFound
    return row["body_gzip"]
