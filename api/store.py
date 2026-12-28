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


def _pool(size: int, options: str) -> ConnectionPool:
    return ConnectionPool(
        os.environ["DATABASE_URL"],
        min_size=1,
        max_size=size,
        timeout=3,
        open=False,
        check=ConnectionPool.check_connection,
        # A shared pooler gives each transaction any server connection, so nothing is prepared.
        kwargs={"row_factory": dict_row, "options": options, "prepare_threshold": None},
    )


# Orders and evidence share no connections, so busy evidence cannot slow a sale.
EVIDENCE_CONNECTIONS = 6
shop = _pool(10, "-c statement_timeout=5000")
evidence = _pool(
    EVIDENCE_CONNECTIONS,
    "-c lock_timeout=1000 -c statement_timeout=5000 -c idle_in_transaction_session_timeout=5000",
)


class Conflict(Exception):
    pass


class NotFound(Exception):
    pass


def ready() -> None:
    with shop.connection() as db:
        db.execute("SELECT 1 FROM orders LIMIT 1")


# Selling. These touch only checkouts and orders.


def create_checkout(session_id: UUID, release: str) -> dict:
    with shop.connection() as db:
        return db.execute(
            """INSERT INTO checkouts (id, session_id, quote_id, quoted_paise, release)
               VALUES (%s, %s, %s, %s, %s) RETURNING id, quote_id, quoted_paise""",
            (uuid4(), session_id, uuid4(), ITEM_PAISE - COUPON_PAISE, release),
        ).fetchone()


def place_order(checkout_id: UUID, body: PlaceOrder, fixture: str) -> tuple[int, dict]:
    """Save at most one order for a checkout. Return the HTTP status and body."""
    with shop.connection() as db:
        checkout = db.execute(
            """SELECT quote_id, quoted_paise, phase FROM checkouts
               WHERE id = %s FOR NO KEY UPDATE""",
            (checkout_id,),
        ).fetchone()
        if checkout is None:
            raise NotFound
        if checkout["quote_id"] != body.quote_id:
            return 409, {"error": "quote_conflict"}
        existing = db.execute(
            "SELECT id, checkout_id FROM orders WHERE checkout_id = %s", (checkout_id,)
        ).fetchone()
        if existing:
            return 200, existing
        if checkout["phase"] == "closed":
            return 409, {"error": "checkout_closed"}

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
        return status, reply


# Evidence


def _lock_evidence(db: psycopg.Connection, checkout_id: UUID) -> None:
    """Take evidence for one checkout one record at a time. Orders never wait for this."""
    try:
        db.execute(
            "INSERT INTO reviews (checkout_id) VALUES (%s) ON CONFLICT DO NOTHING", (checkout_id,)
        )
    except psycopg.errors.ForeignKeyViolation:
        raise NotFound from None
    db.execute("SELECT 1 FROM reviews WHERE checkout_id = %s FOR UPDATE", (checkout_id,))


def _request_review(db: psycopg.Connection, checkout_id: UUID) -> None:
    """Mark the review out of date, in the same transaction as the new evidence."""
    db.execute(
        "UPDATE reviews SET requested = requested + 1, due_at = now() WHERE checkout_id = %s",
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


def record_server(checkout_id: UUID, body: AttemptBody, status: int, trace_id: str) -> None:
    """Keep the first request and first response seen for an attempt."""
    with evidence.connection() as db:
        _lock_evidence(db, checkout_id)
        _check_seq(db, checkout_id, body)
        for kind, http_status in (("request", None), ("response", status)):
            db.execute(
                """INSERT INTO observations
                     (event_id, checkout_id, attempt_id, seq, kind, http_status, trace_id)
                   VALUES (%s, %s, %s, %s, %s, %s, %s)
                   ON CONFLICT (checkout_id, attempt_id, kind) DO NOTHING""",
                (uuid4(), checkout_id, body.attempt_id, body.seq, kind, http_status, trace_id),
            )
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
    with evidence.connection() as db:
        _lock_evidence(db, checkout_id)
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


def request_missed_reviews() -> None:
    """Find checkouts whose records were lost before anyone could ask for a review."""
    with evidence.connection() as db:
        db.execute(
            """INSERT INTO reviews (checkout_id)
               SELECT c.id FROM checkouts c LEFT JOIN reviews r ON r.checkout_id = c.id
               WHERE c.created_at > now() - interval '1 day'
                 AND (r.checkout_id IS NULL
                      OR (c.phase = 'closed' AND NOT r.saw_closed AND r.requested = r.completed))
               ORDER BY c.id
               ON CONFLICT (checkout_id)
               DO UPDATE SET requested = reviews.requested + 1, due_at = now()"""
        )


def claim_review(db: psycopg.Connection) -> UUID | None:
    """Lock one outdated review. Other workers skip it."""
    row = db.execute(
        """SELECT checkout_id FROM reviews
           WHERE requested > completed AND due_at <= now()
           ORDER BY due_at, checkout_id LIMIT 1 FOR UPDATE SKIP LOCKED"""
    ).fetchone()
    return row and row["checkout_id"]


def finish_review(
    db: psycopg.Connection, checkout_id: UUID, decision: Decision, closed: bool
) -> None:
    db.execute(
        """UPDATE reviews SET verdict = %s, reasons = %s, saw_closed = %s,
                  completed = requested, checked_at = now()
           WHERE checkout_id = %s""",
        (decision.verdict, list(decision.reasons), closed, checkout_id),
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
  SELECT c.id AS checkout_id, c.created_at, c.release, r.reasons,
         coalesce(r.requested, 1) AS revision,
         CASE WHEN r.requested = r.completed AND (r.saw_closed OR c.phase = 'open')
              THEN r.verdict END AS verdict,
         o.total_paise AS saved_paise, s.amount_paise AS shown_paise,
         EXISTS (SELECT 1 FROM captures WHERE checkout_id = c.id) AS captured
  FROM checkouts c
  LEFT JOIN reviews r ON r.checkout_id = c.id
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
    with evidence.connection() as db:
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
        where.append(
            "r.requested = r.completed AND (r.saw_closed OR c.phase = 'open') AND r.verdict = %s"
        )
        values.append(verdict)
    if after:
        where.append("(c.created_at, c.id) < (%s, %s)")
        values += _read_cursor(after)
    query = f"{_SUMMARY} WHERE {' AND '.join(where)} ORDER BY c.created_at DESC, c.id DESC LIMIT %s"
    with evidence.connection() as db:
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
    with evidence.connection() as db:
        try:
            added = db.execute(
                """INSERT INTO captures (checkout_id, format_version, body_gzip)
                   VALUES (%s, 1, %s) ON CONFLICT (checkout_id) DO NOTHING""",
                (checkout_id, body),
            )
        except psycopg.errors.ForeignKeyViolation:
            raise NotFound from None
        if added.rowcount:
            return True
    if read_capture(checkout_id) != body:
        raise Conflict("capture_conflict")
    return False


def read_capture(checkout_id: UUID) -> bytes:
    with evidence.connection() as db:
        row = db.execute(
            "SELECT body_gzip FROM captures WHERE checkout_id = %s", (checkout_id,)
        ).fetchone()
    if row is None:
        raise NotFound
    return row["body_gzip"]
