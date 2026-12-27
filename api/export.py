"""Turn a proven wrong total into a small test case. Data only, never code."""
from store import Conflict


def build_case(review: dict, expected_paise: int) -> dict:
    if review["verdict"] != "amount_mismatch":
        raise Conflict("not_exportable")
    if review["shown_paise"] != expected_paise:
        raise Conflict("expectation_differs")

    steps = [{"do": "open_shop"}]
    for attempt in review["attempts"]:
        # The server answered but the page showed a failure, so the reply was lost.
        lost = attempt["outcome"] == "failure" and attempt["http_status"] in (200, 201)
        if attempt["outcome"] != "success" and not lost:
            raise Conflict("not_exportable")
        steps.append({"do": "place_order", "reply": "lost" if lost else "delivered"})

    return {
        "version": 1,
        "checkout_id": str(review["checkout_id"]),
        "kind": "amount_mismatch",
        "expected_paise": expected_paise,
        "saved_paise": review["saved_paise"],
        "steps": steps,
    }
