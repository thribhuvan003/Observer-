CREATE TABLE reviews (
  checkout_id uuid PRIMARY KEY REFERENCES checkouts(id),
  requested bigint NOT NULL DEFAULT 1,
  completed bigint NOT NULL DEFAULT 0,
  verdict text CHECK (verdict IN ('match','amount_mismatch','saved_despite_failure',
    'success_without_order','unknown')),
  reasons text[] NOT NULL DEFAULT '{}',
  due_at timestamptz NOT NULL DEFAULT now(),
  checked_at timestamptz,
  -- An order never writes here. If it closed after the last look, the answer is out of date.
  saw_closed boolean NOT NULL DEFAULT false,
  CHECK (completed >= 0 AND requested >= completed)
);
CREATE INDEX pending_review ON reviews(due_at,checkout_id) WHERE requested > completed;
CREATE INDEX checkout_newest ON checkouts(created_at DESC,id DESC);
