CREATE TABLE checkouts (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL,
  quote_id uuid NOT NULL UNIQUE,
  quoted_paise bigint NOT NULL CHECK (quoted_paise BETWEEN 1 AND 99999999),
  release text NOT NULL CHECK (length(release) BETWEEN 1 AND 80),
  phase text NOT NULL DEFAULT 'open' CHECK (phase IN ('open','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CHECK ((phase = 'closed') = (closed_at IS NOT NULL))
);
CREATE INDEX checkout_session ON checkouts(session_id, created_at DESC);

CREATE TABLE orders (
  id uuid PRIMARY KEY,
  checkout_id uuid NOT NULL UNIQUE REFERENCES checkouts(id),
  creator_attempt_id uuid NOT NULL,
  total_paise bigint NOT NULL CHECK (total_paise BETWEEN 1 AND 99999999),
  saved_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE observations (
  event_id uuid PRIMARY KEY,
  checkout_id uuid NOT NULL REFERENCES checkouts(id),
  attempt_id uuid NOT NULL,
  seq integer NOT NULL CHECK (seq >= 0),
  kind text NOT NULL CHECK (kind IN ('submit','result','request','response')),
  amount_paise bigint CHECK (amount_paise BETWEEN 1 AND 99999999),
  outcome text CHECK (outcome IN ('success','failure','unknown')),
  http_status integer CHECK (http_status BETWEEN 100 AND 599),
  trace_id text CHECK (trace_id ~ '^[0-9a-f]{32}$'),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (checkout_id,attempt_id,kind),
  CHECK (kind <> 'submit' OR amount_paise IS NOT NULL),
  CHECK (kind <> 'result' OR outcome IS NOT NULL)
);
CREATE INDEX obs_lookup ON observations(checkout_id,seq,event_id);
