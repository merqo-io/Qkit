-- 0136: a vendor reads only their own Telegram ready-alert rows and cannot
-- write them; anon sees nothing. Fixtures roll back with the transaction.
begin;
select plan(6);

insert into auth.users (id, instance_id, aud, role, email)
select ('0136a000-0000-0000-0000-00000000000' || n)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'ready-notif-' || n || '@test.local'
from generate_series(1, 2) n;
insert into qkit.vendors (id)
select ('0136a000-0000-0000-0000-00000000000' || n)::uuid from generate_series(1, 2) n;

insert into qkit.booths (id, vendor_id, name, short_code, menu_items) values
  ('0136a000-0000-0000-0000-0000000000b1', '0136a000-0000-0000-0000-000000000001', 'A', 'rdyNotA1', '[]'),
  ('0136a000-0000-0000-0000-0000000000b2', '0136a000-0000-0000-0000-000000000002', 'B', 'rdyNotB1', '[]');

insert into qkit.orders (id, booth_id, customer_name, items, total_cents) values
  ('0136a000-0000-0000-0000-0000000000c1', '0136a000-0000-0000-0000-0000000000b1', 'x', '[]', 0),
  ('0136a000-0000-0000-0000-0000000000c2', '0136a000-0000-0000-0000-0000000000b2', 'y', '[]', 0);

insert into qkit.order_ready_notifications (order_id, vendor_id, booth_id) values
  ('0136a000-0000-0000-0000-0000000000c1', '0136a000-0000-0000-0000-000000000001', '0136a000-0000-0000-0000-0000000000b1'),
  ('0136a000-0000-0000-0000-0000000000c2', '0136a000-0000-0000-0000-000000000002', '0136a000-0000-0000-0000-0000000000b2');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"0136a000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select is((select count(*)::int from qkit.order_ready_notifications), 1,
  'a vendor sees only their own rows');
select is((select vendor_id::text from qkit.order_ready_notifications),
  '0136a000-0000-0000-0000-000000000001', 'and it is theirs');
select throws_ok(
  $$ insert into qkit.order_ready_notifications (order_id, vendor_id, booth_id)
     values (gen_random_uuid(), '0136a000-0000-0000-0000-000000000001',
             '0136a000-0000-0000-0000-0000000000b1') $$,
  '42501', null, 'a vendor cannot insert');
select throws_ok(
  $$ update qkit.order_ready_notifications set tap_count = 9 $$,
  '42501', null, 'a vendor cannot update');
select throws_ok(
  $$ delete from qkit.order_ready_notifications $$,
  '42501', null, 'a vendor cannot delete');

reset role;
set local role anon;
select throws_ok(
  $$ select count(*) from qkit.order_ready_notifications $$,
  '42501', null, 'anon cannot read');

select * from finish();
rollback;
