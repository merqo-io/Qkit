-- Optional "your order is ready" email. The address lives in its own table,
-- not on qkit.orders, because orders is in the supabase_realtime publication
-- and is read by the public board and status views: a column there could leak
-- into their payloads.
--
-- Service-role only: RLS on with no policies, and no grant to anon or
-- authenticated. The checkout server action stores a row only when the
-- customer ticked the opt-in box; advanceOrder's ready transition claims it
-- (delete returning) and sends once. link_url is the customer's order page,
-- computed server-side at checkout.
CREATE TABLE qkit.order_ready_emails (
  order_id   UUID PRIMARY KEY REFERENCES qkit.orders(id) ON DELETE CASCADE,
  email      TEXT NOT NULL CHECK (char_length(email) <= 254),
  link_url   TEXT CHECK (char_length(link_url) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE qkit.order_ready_emails ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON qkit.order_ready_emails FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON qkit.order_ready_emails TO service_role;

-- The notice promises deletion once the order is finished. Covers every path
-- to completed/cancelled (vendor taps, auto-clear sweep, SQL stale sweep).
-- SECURITY DEFINER because the updating vendor has no privilege on the table.
CREATE FUNCTION qkit.drop_finished_order_ready_emails()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM qkit.order_ready_emails WHERE order_id = NEW.id;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION qkit.drop_finished_order_ready_emails()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER orders_drop_finished_ready_emails
  AFTER UPDATE OF status ON qkit.orders
  FOR EACH ROW
  WHEN (NEW.status IN ('completed', 'cancelled')
        AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION qkit.drop_finished_order_ready_emails();
