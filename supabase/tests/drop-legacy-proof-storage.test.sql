begin;
select no_plan();

select hasnt_column('qkit', 'orders', 'payment_proof_path', '0141 dropped orders.payment_proof_path');
select hasnt_column('qkit', 'orders', 'payment_proof_hash', '0141 dropped orders.payment_proof_hash');
select hasnt_index('qkit', 'orders', 'orders_payment_proof_hash_idx', '0141 dropped the proof hash index');
select hasnt_table('qkit', 'proof_storage_deletions', '0141 dropped the proof deletion queue');
select hasnt_table('qkit', 'payments', '0141 dropped the legacy payments ledger');
select hasnt_function('qkit', 'queue_proof_storage_deletion', '0141 dropped the queue trigger function');
select is(
  (select count(*)::int from pg_trigger where tgname = 'orders_queue_proof_storage_deletion'),
  0, '0141 dropped the order delete trigger');
select is(
  (select count(*)::int from pg_policies where schemaname = 'storage' and policyname = 'payment_proofs_vendor_select'),
  0, '0141 dropped the payment-proofs storage policy');

select * from finish();
rollback;
