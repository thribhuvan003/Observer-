"""What the browser may send. Unknown fields are rejected."""
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

Seq = Annotated[int, Field(strict=True, ge=0, le=2_147_483_647)]
Paise = Annotated[int, Field(strict=True, ge=1, le=99_999_999)]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class NewCheckout(Body):
    session_id: UUID


class PlaceOrder(Body):
    attempt_id: UUID
    seq: Seq
    quote_id: UUID


class Submit(Body):
    event_id: UUID
    attempt_id: UUID
    seq: Seq
    kind: Literal["submit"]
    amount_paise: Paise


class Result(Body):
    event_id: UUID
    attempt_id: UUID
    seq: Seq
    kind: Literal["result"]
    outcome: Literal["success", "failure", "unknown"]


Observation = Annotated[Submit | Result, Field(discriminator="kind")]
