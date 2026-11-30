-- The order page shows an unavailable (sold out) item greyed out instead of
-- hiding it, so get_booth_for_order returns every item with its `available`
-- flag. place_order / place_walkup_order still reject unavailable items
-- server-side. Cost fields stay stripped.
-- Must apply after 0126: this body is 0126's (Pro-gated hours) minus the
-- availability filter.
CREATE OR REPLACE FUNCTION qkit.get_booth_for_order(p_short_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = qkit
AS $$
DECLARE
  b qkit.booths;
  v_social jsonb;
  safe_menu jsonb;
BEGIN
  SELECT * INTO b FROM qkit.booths WHERE short_code = p_short_code;
  IF NOT FOUND THEN
    RETURN NULL;  -- unresolved / rotated-away code
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'merqo' AND table_name = 'vendor_profile'
  ) THEN
    SELECT social_links INTO v_social FROM merqo.vendor_profile WHERE vendor_id = b.vendor_id;
  END IF;

  -- Strip cost_cents from every menu item; unavailable items stay in the list
  -- so the order page can show them as sold out.
  SELECT COALESCE(jsonb_agg(
    CASE WHEN jsonb_typeof(mi->'option_groups') = 'array' THEN
      jsonb_set(mi - 'cost_cents', '{option_groups}', (
        SELECT COALESCE(jsonb_agg(
          CASE WHEN jsonb_typeof(g->'choices') = 'array' THEN
            jsonb_set(g, '{choices}', (
              SELECT COALESCE(jsonb_agg(c - 'cost_delta_cents'), '[]'::jsonb)
              FROM jsonb_array_elements(g->'choices') AS c
            ))
          ELSE g END
        ), '[]'::jsonb)
        FROM jsonb_array_elements(mi->'option_groups') AS g
      ))
    ELSE mi - 'cost_cents' END
  ), '[]'::jsonb)
  INTO safe_menu
  FROM jsonb_array_elements(b.menu_items) AS mi;

  RETURN jsonb_build_object(
    'booth_id',        b.id,
    'name',            b.name,
    'image_url',       b.image_url,
    'hours',           CASE WHEN qkit.booth_pro_gates_active(b.id) THEN b.hours END,
    'is_active',       b.is_active,
    'servable',        qkit.booth_servable(b.id),
    'menu_items',      safe_menu,
    'menu_categories', b.menu_categories,
    'remaining',       qkit.booth_remaining_stock(b.id),
    'social_links',    COALESCE(b.social_links, v_social, '{}'::jsonb)
  );
END;
$$;
