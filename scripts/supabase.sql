-- Hosted copy only. Run after db/*.sql has been applied inside the schema "shop".
-- The schema is not exposed by the data API, and the app's login can do only what the app does.
CREATE ROLE observer LOGIN;
ALTER ROLE observer SET search_path = shop;
ALTER ROLE observer SET statement_timeout = '5s';
ALTER ROLE observer SET lock_timeout = '1s';
ALTER ROLE observer SET idle_in_transaction_session_timeout = '5s';
GRANT USAGE ON SCHEMA shop TO observer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA shop TO observer;

-- Made-up orders older than a week are deleted every night.
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule('forget-old-orders', '30 20 * * *', $$
  WITH old AS (SELECT id FROM shop.checkouts WHERE created_at < now() - interval '7 days'),
  a AS (DELETE FROM shop.captures WHERE checkout_id IN (SELECT id FROM old)),
  b AS (DELETE FROM shop.reviews WHERE checkout_id IN (SELECT id FROM old)),
  c AS (DELETE FROM shop.observations WHERE checkout_id IN (SELECT id FROM old)),
  d AS (DELETE FROM shop.orders WHERE checkout_id IN (SELECT id FROM old))
  DELETE FROM shop.checkouts WHERE id IN (SELECT id FROM old)
$$);
