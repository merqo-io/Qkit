-- A vendor can require a minimum quantity of a menu item per order (for
-- example skewers sold in twos).
--
-- The minimum lives on the menu item as the optional integer minOrderQty, in
-- booths.menu_items like the other per-item settings, so there is no column to
-- add and existing menus are unchanged (absent = no minimum). Only a JSON
-- number of 2 or more counts; anything else is ignored rather than blocking
-- every order for the item.
--
-- Customer (qr) orders are refused when an item is present below its minimum.
-- Counter and walk-up orders are staff-entered and are not held to it. The
-- minimum is read from the booth's CURRENT menu and sums every line of the
-- item, so one item ordered with different options still counts together.

CREATE OR REPLACE FUNCTION qkit.enforce_min_order_qty()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_bad record;
BEGIN
  IF NEW.source IS DISTINCT FROM 'qr' THEN
    RETURN NEW;
  END IF;

  SELECT m.item_id, m.min_qty, l.qty INTO v_bad
  FROM (
    SELECT mi->>'id' AS item_id, (mi->>'minOrderQty')::int AS min_qty
    FROM qkit.booths b,
         jsonb_array_elements(
           CASE WHEN jsonb_typeof(b.menu_items) = 'array'
                THEN b.menu_items ELSE '[]'::jsonb END
         ) AS mi
    WHERE b.id = NEW.booth_id
      AND jsonb_typeof(mi) = 'object'
      AND jsonb_typeof(mi->'minOrderQty') = 'number'
      AND mi->>'minOrderQty' ~ '^[0-9]+$'
      AND (mi->>'minOrderQty')::int >= 2
  ) AS m
  JOIN (
    SELECT item->>'menuItemId' AS item_id,
           SUM(GREATEST((item->>'quantity')::int, 0))::int AS qty
    FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb)) AS item
    GROUP BY item->>'menuItemId'
  ) AS l ON l.item_id = m.item_id
  WHERE l.qty < m.min_qty
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'ORDER_BELOW_MIN: item % needs at least %, order has %',
      v_bad.item_id, v_bad.min_qty, v_bad.qty;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION qkit.enforce_min_order_qty() FROM PUBLIC;

DROP TRIGGER IF EXISTS orders_min_order_qty ON qkit.orders;
CREATE TRIGGER orders_min_order_qty
  BEFORE INSERT ON qkit.orders
  FOR EACH ROW
  EXECUTE FUNCTION qkit.enforce_min_order_qty();
