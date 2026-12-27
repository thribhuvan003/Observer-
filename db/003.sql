CREATE TABLE captures (
  checkout_id uuid PRIMARY KEY REFERENCES checkouts(id),
  format_version integer NOT NULL CHECK (format_version = 1),
  body_gzip bytea NOT NULL CHECK (octet_length(body_gzip) BETWEEN 1 AND 1048576),
  stored_at timestamptz NOT NULL DEFAULT now()
);
