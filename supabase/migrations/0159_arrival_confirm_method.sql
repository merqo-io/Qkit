-- How a booth that holds prep until the customer arrives (0064) is told they
-- are there: 'tap' is the button on the customer's own status page, 'qr_scan'
-- is a poster scanned at the counter. Existing booths stay on 'tap': they have
-- no poster up, so anything else would block their customers.
--
-- Apply by hand, after deploying the code. The app reads and saves 'tap' while
-- the column is missing. Independent of 0156 to 0158.
--
-- Rollback (the app returns to 'tap' on its own):
--   ALTER TABLE qkit.booths DROP COLUMN arrival_confirm_method;

ALTER TABLE qkit.booths
  ADD COLUMN IF NOT EXISTS arrival_confirm_method text NOT NULL DEFAULT 'tap'
    CHECK (arrival_confirm_method IN ('tap', 'qr_scan'));

COMMENT ON COLUMN qkit.booths.arrival_confirm_method IS
  'How arrival is confirmed when requires_arrival_confirm is on: tap (button on '
  'the status page) or qr_scan (poster at the counter).';

-- booths has column-level INSERT/UPDATE grants (0091, 0095); a new column is
-- not covered by them until it is named.
GRANT INSERT (arrival_confirm_method), UPDATE (arrival_confirm_method)
  ON qkit.booths TO authenticated;
