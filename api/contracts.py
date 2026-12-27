"""What callers may send. Unknown fields are rejected."""
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

Seq = Annotated[int, Field(strict=True, ge=0, le=2_147_483_647)]
Paise = Annotated[int, Field(strict=True, ge=1, le=99_999_999)]
Verdict = Literal[
    "match", "amount_mismatch", "saved_despite_failure", "success_without_order", "unknown"
]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class NewCheckout(Body):
    session_id: UUID


class AttemptBody(Body):
    attempt_id: UUID
    seq: Seq


class PlaceOrder(AttemptBody):
    quote_id: UUID


class Submit(AttemptBody):
    event_id: UUID
    kind: Literal["submit"]
    amount_paise: Paise


class Result(AttemptBody):
    event_id: UUID
    kind: Literal["result"]
    outcome: Literal["success", "failure", "unknown"]


Observation = Annotated[Submit | Result, Field(discriminator="kind")]


class ConfirmExport(Body):
    """The reviewer states the total the order should have had."""

    expected_paise: Paise
