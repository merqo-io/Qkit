-- Close the default PUBLIC EXECUTE on five internal helpers that /admin/schema
-- flagged. No earlier migration granted or revoked them, so anon and
-- authenticated inherited PUBLIC's default. Same fix style as 0038/0041.
--
-- Called only from SECURITY DEFINER functions (place_order, get_booth_for_order,
-- the orders_stock_sync trigger), which run as the owner and need no caller
-- grant: no role other than service_role needs these.
REVOKE EXECUTE ON FUNCTION qkit.booth_open(jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION qkit.order_item_quantities(jsonb) FROM PUBLIC, anon, authenticated;

-- Invoked in the caller's own session, so authenticated keeps EXECUTE but anon
-- does not: can_create_booth from the booths INSERT policy (0039),
-- gen_short_code as the booths.short_code column default (0027), and
-- booth_remaining_stock from the dashboard walk-up menu action.
REVOKE EXECUTE ON FUNCTION qkit.can_create_booth(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION qkit.gen_short_code() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION qkit.booth_remaining_stock(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION qkit.can_create_booth(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION qkit.gen_short_code() TO authenticated;
GRANT EXECUTE ON FUNCTION qkit.booth_remaining_stock(uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION qkit.booth_open(jsonb, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION qkit.order_item_quantities(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION qkit.can_create_booth(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION qkit.gen_short_code() TO service_role;
GRANT EXECUTE ON FUNCTION qkit.booth_remaining_stock(uuid) TO service_role;
