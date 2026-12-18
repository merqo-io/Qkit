-- Free-limit gaps for direct PostgREST writes.
--   1. Activating a booth (is_active false -> true, or moving an active booth
--      to another vendor) respects the one-active-booth Free cap.
--   2. An item whose option groups changed may not hold more than 3 groups on
--      Free, even when it reuses a legacy id. Over-cap items whose groups are
--      untouched stay writable, so a downgraded menu is still readable and
--      editable elsewhere; the app already tells the vendor to trim.
-- The modifier_groups library needs no cap: order paths read only the inline
-- copies in menu_items, which the per-item cap above bounds. An unlinked
-- library entry grants no capability.
--
-- Rollback: restore enforce_menu_caps from 0126, then
--   DROP TRIGGER booths_enforce_active_cap ON qkit.booths;
--   DROP FUNCTION qkit.enforce_booth_active_cap();

CREATE FUNCTION qkit.enforce_booth_active_cap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE
SET search_path = ''
AS $$
BEGIN
  IF NOT NEW.is_active
     OR (OLD.is_active AND NEW.vendor_id = OLD.vendor_id) THEN
    RETURN NULL;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('qkit.booths.creation_cap'), pg_catalog.hashtext(NEW.vendor_id::text));
  IF NOT coalesce(qkit.vendor_entitled(NEW.vendor_id), false) THEN
    IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'free booth activation requires READ COMMITTED isolation'
        USING ERRCODE = '22023';
    END IF;
    IF (SELECT count(*) FROM qkit.booths
         WHERE vendor_id = NEW.vendor_id AND is_active) > 1 THEN
      RAISE EXCEPTION 'free active booth limit exceeded'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER booths_enforce_active_cap
  AFTER UPDATE OF is_active, vendor_id ON qkit.booths
  FOR EACH ROW EXECUTE FUNCTION qkit.enforce_booth_active_cap();

REVOKE ALL ON FUNCTION qkit.enforce_booth_active_cap()
  FROM PUBLIC, anon, authenticated, service_role;

-- Everything but the option group check is as in 0126.
CREATE OR REPLACE FUNCTION qkit.enforce_menu_caps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_items JSONB := NEW.menu_items;
  v_old JSONB;
  v_relaxed BOOLEAN;
BEGIN
  IF pg_catalog.jsonb_typeof(v_items) <> 'array' THEN
    RETURN NEW;
  END IF;
  IF NOT qkit.vendor_has_free_caps(NEW.vendor_id) THEN
    RETURN NEW;
  END IF;

  v_relaxed := TG_OP = 'UPDATE' AND NEW.vendor_id = OLD.vendor_id;
  IF v_relaxed THEN
    v_old := OLD.menu_items;
    v_relaxed := pg_catalog.jsonb_typeof(v_old) = 'array';
  END IF;

  IF pg_catalog.jsonb_array_length(v_items) > 6
     AND NOT (v_relaxed
              AND pg_catalog.jsonb_array_length(v_items)
                  <= pg_catalog.jsonb_array_length(v_old)) THEN
    RAISE EXCEPTION 'free plan menu item limit exceeded'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_items) AS mi
    WHERE pg_catalog.jsonb_typeof(mi -> 'option_groups') = 'array'
      AND pg_catalog.jsonb_array_length(mi -> 'option_groups') > 3
      AND NOT (
        v_relaxed
        AND mi ->> 'id' IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM pg_catalog.jsonb_array_elements(v_old) AS oi
          WHERE oi ->> 'id' = mi ->> 'id'
            AND oi -> 'option_groups' = mi -> 'option_groups'
        )
      )
  ) THEN
    RAISE EXCEPTION 'free plan option group limit exceeded'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;
