"""Say where to look first. Fixed rules by default, or a model if someone turns one on.

The verdict is already settled. Nothing here can change it.
"""
import json
import logging
import os
from functools import lru_cache
from typing import Annotated

import anthropic
from pydantic import BaseModel, StringConstraints

from store import Conflict

log = logging.getLogger("uvicorn.error")
MODEL = os.environ.get("EXPLAIN_MODEL")
Line = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]

TASK = """A checkout page and its saved order disagree. You get the recorded facts as JSON. \
Amounts are in paise (100 paise = 1 rupee); write them as rupees. The verdict is final.
cause: the most likely technical cause, in one short plain sentence. Say "probably".
check: the first place in the code or logs to look, in one short plain sentence.
Use only the facts given. If they fit several causes, name the one that explains every fact."""


class Explanation(BaseModel):
    cause: Line
    check: Line


def explain(review: dict) -> dict:
    fixed = _rule(review)
    if MODEL:
        try:
            return _ask(MODEL, _facts(review)).model_dump() | {"source": "model"}
        except (anthropic.AnthropicError, ValueError) as exc:
            log.warning("model not used: %s", type(exc).__name__)
    return fixed.model_dump() | {"source": "rule"}


def _rule(review: dict) -> Explanation:
    match review["verdict"]:
        case "amount_mismatch":
            gap = abs(review["saved_paise"] - review["shown_paise"]) / 100
            return Explanation(
                cause="The page and the server worked out different totals.",
                check=f"Look for a coupon, tax or fee of ₹{gap:g} that only one side counts.",
            )
        case "saved_despite_failure":
            return Explanation(
                cause="The order was saved, but the page never got the good news.",
                check="Look at timeouts and dropped replies between the page and the server.",
            )
        case "success_without_order":
            return Explanation(
                cause="The page showed success without a saved order behind it.",
                check="Look at how the page handles a reply that is not a success.",
            )
        case _:
            raise Conflict("nothing_to_explain")


def _facts(review: dict) -> str:
    """Only what happened. No IDs, names, page text or replay."""
    facts = {key: review[key] for key in ("verdict", "reasons", "shown_paise", "saved_paise")}
    facts["tries"] = [
        {key: attempt[key] for key in ("shown_paise", "http_status", "outcome")}
        for attempt in review["attempts"]
    ]
    return json.dumps(facts, sort_keys=True)


@lru_cache(maxsize=256)  # The same facts are paid for once.
def _ask(model: str, facts: str) -> Explanation:
    client = anthropic.Anthropic(timeout=20, max_retries=0)
    reply = client.messages.parse(
        model=model,
        max_tokens=2000,
        system=TASK,
        messages=[{"role": "user", "content": facts}],
        output_format=Explanation,
    )
    if reply.stop_reason != "end_turn" or reply.parsed_output is None:
        raise ValueError(reply.stop_reason)
    return reply.parsed_output
