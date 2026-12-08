begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email) values
  ('a0000000-0000-0000-0000-00000000b301', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'legacy-proof@test.local');
insert into qkit.vendors (id) values ('a0000000-0000-0000-0000-00000000b301') on conflict (id) do nothing;
insert into qkit.booths (id, vendor_id, name) values
  ('b0000000-0000-0000-0000-00000000b401', 'a0000000-0000-0000-0000-00000000b301', 'legacy-proof booth');
insert into qkit.orders (booth_id, order_number, customer_name, items, total_cents, payment_proof_path, payment_proof_hash) values
  ('b0000000-0000-0000-0000-00000000b401', 'L-001', 'with proof', '[]'::jsonb, 100, 'v/legacy-one.webp', 'hash-one'),
  ('b0000000-0000-0000-0000-00000000b401', 'L-002', 'no proof', '[]'::jsonb, 100, null, null),
  ('b0000000-0000-0000-0000-00000000b401', 'L-003', 'already queued', '[]'::jsonb, 100, 'v/legacy-two.webp', 'hash-two');
insert into qkit.proof_storage_deletions (bucket, path) values ('payment-proofs', 'v/legacy-two.webp');

-- Migration body, run twice to prove idempotency.
create temp table migration_sql as select $m$
  insert into qkit.proof_storage_deletions (bucket, path)
  select distinct 'payment-proofs', o.payment_proof_path
  from qkit.orders o
  where o.payment_proof_path is not null
    and not exists (
      select 1 from qkit.proof_storage_deletions d
      where d.bucket = 'payment-proofs' and d.path = o.payment_proof_path
    );
  update qkit.orders set payment_proof_path = null, payment_proof_hash = null
  where payment_proof_path is not null or payment_proof_hash is not null;
$m$ as body;

do $$ begin execute (select body from migration_sql); end $$;

select results_eq(
  $$ select bucket, path from qkit.proof_storage_deletions $$,
  $$ values ('payment-proofs'::text, 'v/legacy-two.webp'::text), ('payment-proofs'::text, 'v/legacy-one.webp'::text) $$,
  'new paths are queued in the drain shape');
select is((select count(*)::int from qkit.proof_storage_deletions where path = 'v/legacy-two.webp'), 1, 'a path already in the queue is not queued again');
select is((select count(*)::int from qkit.orders where payment_proof_path is not null or payment_proof_hash is not null), 0, 'proof pointers are cleared');
select is((select count(*)::int from qkit.orders where booth_id = 'b0000000-0000-0000-0000-00000000b401'), 3, 'orders themselves are untouched');

do $$ begin execute (select body from migration_sql); end $$;
select is((select count(*)::int from qkit.proof_storage_deletions), 2, 're-running queues nothing twice');

delete from qkit.booths where id = 'b0000000-0000-0000-0000-00000000b401';
select is((select count(*)::int from qkit.proof_storage_deletions), 2, 'deleting the cleared orders queues nothing more');

select * from finish();
rollback;
