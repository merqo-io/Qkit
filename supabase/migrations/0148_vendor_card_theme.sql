-- Vendor-chosen skin for the order cards on the vendor board. 'clean' is the
-- default and the only free theme; 'ticket' and 'receipt' are gated to qkit-tier
-- vendors and running Event Passes by the app (resolveEntitlement.cardThemes),
-- not here, so a lapsed vendor keeps the stored choice for when they re-upgrade.
ALTER TABLE qkit.vendors
  ADD COLUMN IF NOT EXISTS card_theme text NOT NULL DEFAULT 'clean';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'vendors_card_theme_check'
      AND conrelid = 'qkit.vendors'::regclass
  ) THEN
    ALTER TABLE qkit.vendors
      ADD CONSTRAINT vendors_card_theme_check
      CHECK (card_theme IN ('clean', 'ticket', 'receipt'));
  END IF;
END $$;

-- Column-scoped like board_settings (0050): the vendors_self_update policy
-- still limits the write to the vendor's own row, and no policy is widened.
GRANT UPDATE (card_theme) ON qkit.vendors TO authenticated;
