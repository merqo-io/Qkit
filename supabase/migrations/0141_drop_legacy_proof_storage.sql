-- Final phase of moving payments to paykit: drop the legacy payment-proof
-- storage. 0140 queued and nulled every pointer and the nightly drain emptied
-- the bucket, so nothing reads or writes any of this any more. Every statement
-- is idempotent so the owner can re-run it by hand on staging and prod.

DROP TRIGGER IF EXISTS orders_queue_proof_storage_deletion ON qkit.orders;
DROP FUNCTION IF EXISTS qkit.queue_proof_storage_deletion();
DROP TABLE IF EXISTS qkit.proof_storage_deletions;

-- Dropping the columns also drops their column-level UPDATE grants (0088).
DROP INDEX IF EXISTS qkit.orders_payment_proof_hash_idx;
ALTER TABLE qkit.orders DROP COLUMN IF EXISTS payment_proof_path;
ALTER TABLE qkit.orders DROP COLUMN IF EXISTS payment_proof_hash;

DROP POLICY IF EXISTS "payment_proofs_vendor_select" ON storage.objects;

-- Refuse to drop a bucket that still holds files so nothing is deleted
-- silently. Supabase protects storage tables against direct deletes, so a
-- refusal there is reported as a warning and the bucket is then removed from
-- the dashboard or Storage API; the rest of this migration still applies.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'payment-proofs') THEN
    RAISE EXCEPTION 'payment-proofs bucket still holds objects; empty it before dropping it';
  END IF;
  BEGIN
    DELETE FROM storage.buckets WHERE id = 'payment-proofs';
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'could not delete the payment-proofs bucket row (%); delete the empty bucket in the Supabase dashboard', SQLERRM;
  END;
END;
$$;

DROP TABLE IF EXISTS qkit.payments;
