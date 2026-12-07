-- orders.discount_code_id (0132) decides which discount code the cancel
-- trigger releases a use on, but the freeze trigger did not cover it, nor
-- discount_code and discount_cents, so an order's discount could be
-- rewritten after placement. Freeze all three.
--
-- Deleting a discount code nulls orders.discount_code_id through the FK's
-- ON DELETE SET NULL, which runs as an UPDATE and fires this trigger, so the
-- one transition non-NULL -> NULL of discount_code_id stays allowed. Nulling
-- it can only stop a later release; it cannot point the order at another code.
--
-- Reproduces 0118's function verbatim (including the transaction-local
-- qkit.retention_purge idempotency_key exception) plus those conditions.
CREATE OR REPLACE FUNCTION qkit.orders_freeze_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = qkit
AS $$
BEGIN
  IF NEW.booth_id            IS DISTINCT FROM OLD.booth_id
    OR (OLD.order_number IS NOT NULL AND NEW.order_number IS DISTINCT FROM OLD.order_number)
    OR NEW.customer_name     IS DISTINCT FROM OLD.customer_name
    OR NEW.items             IS DISTINCT FROM OLD.items
    OR NEW.total_cents       IS DISTINCT FROM OLD.total_cents
    OR NEW.created_at        IS DISTINCT FROM OLD.created_at
    OR (
      NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
      AND NOT (
        OLD.idempotency_key IS NOT NULL
        AND NEW.idempotency_key IS NULL
        AND coalesce(current_setting('qkit.retention_purge', true), '') = 'on'
      )
    )
    OR NEW.payment_method_kind IS DISTINCT FROM OLD.payment_method_kind
    OR NEW.access_token      IS DISTINCT FROM OLD.access_token
    OR NEW.discount_code     IS DISTINCT FROM OLD.discount_code
    OR NEW.discount_cents    IS DISTINCT FROM OLD.discount_cents
    OR (
      NEW.discount_code_id IS DISTINCT FROM OLD.discount_code_id
      AND NOT (OLD.discount_code_id IS NOT NULL AND NEW.discount_code_id IS NULL)
    )
  THEN
    RAISE EXCEPTION 'ORDER_IMMUTABLE_COLUMN: financial/identity columns cannot be modified after creation';
  END IF;
  RETURN NEW;
END;
$$;
