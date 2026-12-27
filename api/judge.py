"""Compare what the page showed with what was saved.

This file sees recorded evidence only: no build, release, route or test name.
"""
from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class Attempt:
    attempt_id: UUID
    seq: int
    shown_paise: int | None
    outcome: str | None


@dataclass(frozen=True)
class Order:
    creator_attempt_id: UUID
    total_paise: int


@dataclass(frozen=True)
class Evidence:
    closed: bool
    order: Order | None
    attempts: tuple[Attempt, ...]


@dataclass(frozen=True)
class Decision:
    verdict: str
    reasons: tuple[str, ...]
    shown_paise: int | None


def decide(evidence: Evidence) -> Decision:
    attempts = sorted(evidence.attempts, key=lambda a: a.seq)
    last = attempts[-1] if attempts else None
    outcome = last.outcome if last else None
    order = evidence.order

    if order is None:
        shown = last.shown_paise if last else None
        if not evidence.closed:
            # The order may still arrive, so its absence proves nothing yet.
            return Decision("unknown", ("checkout_still_open",), shown)
        if outcome == "success":
            return Decision("success_without_order", ("success_shown_without_order",), shown)
        if outcome == "failure":
            return Decision("match", ("no_order_and_failure_shown",), shown)
        return Decision("unknown", ("result_not_observed",), shown)

    # Use the attempt that created the order, not the latest one.
    creator = next((a for a in attempts if a.attempt_id == order.creator_attempt_id), None)
    shown = creator.shown_paise if creator else None

    proven = []
    if shown is not None and shown != order.total_paise:
        proven.append(("amount_mismatch", "stored_total_differs"))
    if outcome == "failure":
        proven.append(("saved_despite_failure", "order_saved_but_failure_shown"))
    if proven:
        return Decision(proven[0][0], tuple(reason for _, reason in proven), shown)

    missing = []
    if shown is None:
        missing.append("submit_not_observed")
    if outcome != "success":
        missing.append("result_not_observed")
    if missing:
        return Decision("unknown", tuple(missing), shown)
    if any(a.outcome == "failure" for a in attempts):
        return Decision("match", ("totals_agree", "earlier_failure_resolved"), shown)
    return Decision("match", ("totals_agree",), shown)
