-- StockKit deducts stock from QKit sales by reading merqo.kit_events, so the
-- completion event has to say what was sold, and undoing a completion has to
-- be announced too. No payload carries customer data. LoopKit reads
-- event_data.order_id, which stays at the top level.
--
-- The order_completed emit still fails loudly (0095): a lost business event is
-- worse than a blocked status change. Everything added here is best-effort
-- instead, so it can never stop a vendor working an order.
--
-- Apply by hand. Needs orders.is_test (0152); independent of 0153 to 0157.
--
-- Rollback: restore emit_order_completed from 0095, then
--   CREATE OR REPLACE TRIGGER on_order_completed AFTER UPDATE OF status
--     ON qkit.orders FOR EACH ROW EXECUTE FUNCTION qkit.emit_order_completed();

CREATE OR REPLACE FUNCTION qkit.emit_order_completed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_vendor_id uuid;
  v_payload jsonb;
  v_was_completed boolean := false;
BEGIN
  -- OLD is not assigned on INSERT.
  IF TG_OP = 'UPDATE' THEN
    v_was_completed := OLD.status = 'completed';
  END IF;
  IF (NEW.status = 'completed') = v_was_completed THEN
    RETURN NEW;
  END IF;

  -- Wraps the whole emit so that an undo can swallow any failure, while a
  -- completion re-raises it.
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.routines
      WHERE routine_schema = 'merqo' AND routine_name = 'emit_metric'
    ) THEN
      RETURN NEW;
    END IF;

    SELECT vendor_id INTO v_vendor_id
    FROM qkit.booths WHERE id = NEW.booth_id;

    IF v_vendor_id IS NULL THEN
      RETURN NEW;
    END IF;

    v_payload := jsonb_build_object('order_id', NEW.id);

    -- Odd stored item data can make the quantity cast raise; the event then
    -- goes out with order_id alone.
    BEGIN
      v_payload := v_payload || jsonb_build_object(
        'booth_id', NEW.booth_id,
        'is_test', NEW.is_test,
        -- Read while the order row is locked, so it orders events per order.
        'emitted_at', pg_catalog.clock_timestamp(),
        'items', (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object('menu_item_id', q.menu_item_id, 'qty', q.qty)
              ORDER BY q.menu_item_id
            ),
            '[]'::jsonb
          )
          FROM qkit.order_item_quantities(NEW.items) AS q
          WHERE q.menu_item_id IS NOT NULL
        )
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'order event details failed for order %: %', NEW.id, SQLERRM;
    END;

    PERFORM merqo.emit_metric(
      v_vendor_id,
      'qkit',
      CASE WHEN v_was_completed THEN 'order_uncompleted' ELSE 'order_completed' END,
      v_payload
    );
  EXCEPTION WHEN OTHERS THEN
    IF NOT v_was_completed THEN
      RAISE;
    END IF;
    RAISE WARNING 'order_uncompleted emit failed for order %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

-- Only the trigger runs this function.
REVOKE EXECUTE ON FUNCTION qkit.emit_order_completed()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER on_order_completed
AFTER INSERT OR UPDATE OF status ON qkit.orders
FOR EACH ROW EXECUTE FUNCTION qkit.emit_order_completed();
