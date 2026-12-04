-- 0136: one row per Telegram "order ready" message, so a vendor can see how
-- many were sent, delivered and tapped. Written only by the service role
-- (the sender and the status-page tap action); vendors can read their own rows.
CREATE TABLE qkit.order_ready_notifications (
  order_id         UUID PRIMARY KEY REFERENCES qkit.orders(id) ON DELETE CASCADE,
  vendor_id        UUID NOT NULL,
  booth_id         UUID NOT NULL,
  sent_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at     TIMESTAMPTZ,
  first_tapped_at  TIMESTAMPTZ,
  tap_count        INT NOT NULL DEFAULT 0
);

CREATE INDEX order_ready_notifications_vendor_sent_idx
  ON qkit.order_ready_notifications (vendor_id, sent_at);

ALTER TABLE qkit.order_ready_notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON qkit.order_ready_notifications FROM anon, authenticated;
GRANT SELECT ON qkit.order_ready_notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON qkit.order_ready_notifications
  TO service_role;

CREATE POLICY "order_ready_notifications_vendor_select"
  ON qkit.order_ready_notifications
  FOR SELECT TO authenticated
  USING (
    booth_id IN (
      SELECT id FROM qkit.booths WHERE vendor_id = auth.uid()
    )
  );
