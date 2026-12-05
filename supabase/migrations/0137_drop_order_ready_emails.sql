-- Email is now an optional receipt sent immediately on request, so no address
-- is ever stored and the ready-email table (0131) has no reader or writer.
-- Apply only after the app that stops writing to it is deployed: the previous
-- build still upserts into this table.
DROP TRIGGER IF EXISTS orders_drop_finished_ready_emails ON qkit.orders;
DROP FUNCTION IF EXISTS qkit.drop_finished_order_ready_emails();
DROP TABLE IF EXISTS qkit.order_ready_emails;
