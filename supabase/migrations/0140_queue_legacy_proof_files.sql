-- Phase A of the legacy payment-proof cleanup (payment lives in paykit now):
-- queue every remaining screenshot for the nightly drain, then clear the
-- pointers. Storage cannot drop a non-empty bucket, so the columns and bucket
-- go in a later migration once the drain has emptied it.

-- The delete trigger does not fire on UPDATE and the freeze trigger does not
-- cover the proof columns, so this UPDATE neither double-queues nor is blocked.
-- A re-run finds no non-null paths, so it queues nothing; NOT EXISTS also skips
-- paths already queued by an order delete.
INSERT INTO qkit.proof_storage_deletions (bucket, path)
SELECT DISTINCT 'payment-proofs', o.payment_proof_path
FROM qkit.orders o
WHERE o.payment_proof_path IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM qkit.proof_storage_deletions d
    WHERE d.bucket = 'payment-proofs' AND d.path = o.payment_proof_path
  );

UPDATE qkit.orders
SET payment_proof_path = NULL,
    payment_proof_hash = NULL
WHERE payment_proof_path IS NOT NULL
   OR payment_proof_hash IS NOT NULL;
