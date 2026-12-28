"""Say where to look first. Fixed rules by default, or a model if someone turns one on.

The verdict is already settled. Nothing here can change it.
"""
import json
import logging
import os
import re
from functools import lru_cache
from typing import Annotated

import httpx2
from google import genai
from google.genai import errors, types
from pydantic import BaseModel, StringConstraints

from store import Conflict

log = logging.getLogger("uvicorn.error")
MODEL = os.environ.get("EXPLAIN_MODEL")
Line = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]

TASK = """You help a developer debug a checkout. One click sends one request to POST /api/orders. \
The server works out the total itself, saves one order row and replies 201. There is no payment, cart or email step.
You get the recorded facts as JSON. The verdict is final.
amount_mismatch: the page showed one total and the server saved another.
saved_despite_failure: the order was saved, but the page showed a failure.
success_without_order: the page showed success, but no order was saved.
Each try has the total shown, the HTTP status the page received and what the page then said. \
A null status means no reply reached the page.
cause: the most likely technical cause, in one short plain sentence. Say "probably".
check: the first place in the code or logs to look, in one short plain sentence.
Write amounts like ₹799. Use only the facts given, and name nothing that is not in them."""


class Explanation(BaseModel):
    cause: Line
    check: Line


def explain(review: dict) -> dict:
    fixed = _rule(review)
    if MODEL:
        try:
            return _ask(MODEL, _facts(review)).model_dump() | {"source": "model"}
        except (errors.APIError, httpx2.HTTPError, ValueError) as exc:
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
    facts = {"verdict": review["verdict"], "reasons": review["reasons"]}
    facts |= {"shown": _rupees(review["shown_paise"]), "saved": _rupees(review["saved_paise"])}
    facts["tries"] = [
        {"shown": _rupees(attempt["shown_paise"]), "http_status": attempt["http_status"], "page_said": attempt["outcome"]}
        for attempt in review["attempts"]
    ]
    return json.dumps(facts, sort_keys=True, ensure_ascii=False)


def _rupees(paise: int | None) -> str | None:
    return None if paise is None else f"₹{paise / 100:g}"


@lru_cache(maxsize=256)  # The same facts are paid for once.
def _ask(model: str, facts: str) -> Explanation:
    client = genai.Client(http_options=types.HttpOptions(timeout=15_000))
    reply = client.models.generate_content(
        model=model,
        contents=facts,
        config=types.GenerateContentConfig(
            system_instruction=TASK,
            response_mime_type="application/json",
            response_schema=Explanation,
            max_output_tokens=2000,
        ),
    )
    if not reply.candidates or reply.candidates[0].finish_reason != types.FinishReason.STOP:
        raise ValueError("no complete answer")
    answer = Explanation.model_validate_json(reply.text or "")
    if invented := _amounts(f"{answer.cause} {answer.check}") - _known(facts):
        raise ValueError(f"amounts not in the facts: {len(invented)}")
    return answer


def _amounts(text: str) -> set[float]:
    return {float(number.replace(",", "")) for number in re.findall(r"₹\s*(\d[\d,]*(?:\.\d+)?)", text)}


def _known(facts: str) -> set[float]:
    """Every amount in the facts, and the gaps between them."""
    amounts = _amounts(facts)
    return amounts | {abs(a - b) for a in amounts for b in amounts}
