-- order_ready_emails (0131): service-role only, never reachable through the
-- Realtime publication or the orders table, and a finished order's address is
-- dropped by trigger.
begin;
select no_plan();

select ok(not has_table_privilege(role, 'qkit.order_ready_emails', priv),
  role || ' has no ' || priv || ' on ready emails')
from unnest(array['anon', 'authenticated']) as role,
     unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as priv;

select ok(has_table_privilege('service_role', 'qkit.order_ready_emails', priv),
  'service_role has ' || priv || ' on ready emails')
from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as priv;

select ok(
  (select relrowsecurity from pg_class
   where oid = 'qkit.order_ready_emails'::regclass),
  'RLS is enabled on ready emails');

select is(
  (select count(*)::int from pg_policies
   where schemaname = 'qkit' and tablename = 'order_ready_emails'),
  0, 'ready emails has no policies, so no row is visible to a client role');

select is(
  (select count(*)::int from pg_publication_tables
   where schemaname = 'qkit' and tablename = 'order_ready_emails'),
  0, 'ready emails is not in any Realtime publication');

select is(
  (select count(*)::int from information_schema.columns
   where table_schema = 'qkit' and table_name = 'orders'
     and column_name ilike '%email%'),
  0, 'orders (public views and Realtime payloads) has no email column');

select ok(not has_function_privilege(role,
  'qkit.drop_finished_order_ready_emails()', 'EXECUTE'),
  role || ' cannot call the cleanup trigger function')
from unnest(array['anon', 'authenticated']) as role;

-- Fixtures (superuser, RLS bypassed).
insert into auth.users (id, instance_id, aud, role, email)
values ('00000000-0000-0000-0000-0000000f0001',
        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'ready-email-vendor@test.local');
insert into qkit.vendors (id) values ('00000000-0000-0000-0000-0000000f0001');
insert into qkit.booths (id, vendor_id, name, is_active)
values ('00000000-0000-0000-0000-0000000f0b01',
        '00000000-0000-0000-0000-0000000f0001', 'Email Booth', false);
insert into qkit.orders (id, booth_id, order_number, customer_name, items,
                         total_cents, status)
values
  ('00000000-0000-0000-0000-0000000f0d01', '00000000-0000-0000-0000-0000000f0b01',
   'E-001', 'Cust', '[{"menuItemId":"teh","name":"Teh","quantity":1}]'::jsonb,
   100, 'preparing'),
  ('00000000-0000-0000-0000-0000000f0d02', '00000000-0000-0000-0000-0000000f0b01',
   'E-002', 'Cust', '[{"menuItemId":"teh","name":"Teh","quantity":1}]'::jsonb,
   100, 'preparing');
insert into qkit.order_ready_emails (order_id, email, link_url)
values
  ('00000000-0000-0000-0000-0000000f0d01', 'a@example.com', 'https://x.merqo.io/o/1'),
  ('00000000-0000-0000-0000-0000000f0d02', 'b@example.com', null);

set local role service_role;
insert into qkit.order_ready_emails (order_id, email)
values ('00000000-0000-0000-0000-0000000f0d01', 'c@example.com')
on conflict do nothing;
create temp table claimed as
with d as (
  delete from qkit.order_ready_emails
  where order_id = '00000000-0000-0000-0000-0000000f0d02'
  returning email)
select email from d;
reset role;

select is(
  (select email from qkit.order_ready_emails
   where order_id = '00000000-0000-0000-0000-0000000f0d01'),
  'a@example.com',
  'service_role can insert, and a second insert for the same order does not overwrite');
select is(
  (select email from claimed), 'b@example.com',
  'service_role delete returning gives the claimed row back');
select is(
  (select count(*)::int from qkit.order_ready_emails
   where order_id = '00000000-0000-0000-0000-0000000f0d02'),
  0, 'the claimed row is gone');
insert into qkit.order_ready_emails (order_id, email)
values ('00000000-0000-0000-0000-0000000f0d02', 'b@example.com');

update qkit.orders set status = 'ready'
where id = '00000000-0000-0000-0000-0000000f0d01';
select is(
  (select count(*)::int from qkit.order_ready_emails
   where order_id = '00000000-0000-0000-0000-0000000f0d01'),
  1, 'a ready order keeps its address until it is sent');

update qkit.orders set status = 'completed'
where id = '00000000-0000-0000-0000-0000000f0d01';
select is(
  (select count(*)::int from qkit.order_ready_emails
   where order_id = '00000000-0000-0000-0000-0000000f0d01'),
  0, 'completing an order drops its address');

update qkit.orders set status = 'cancelled'
where id = '00000000-0000-0000-0000-0000000f0d02';
select is(
  (select count(*)::int from qkit.order_ready_emails), 0,
  'cancelling an order drops its address');

select * from finish();
rollback;
