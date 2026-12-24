-- 0153: a repeated walk-up key returns the first order and costs nothing, and
-- stored lines hold known keys only. Fixtures roll back with the transaction.
begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email)
select ('0153d000-0000-0000-0000-00000000000' || n)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'walkup-key-' || n || '@test.local'
from generate_series(1, 2) n;
insert into qkit.vendors (id)
select ('0153d000-0000-0000-0000-00000000000' || n)::uuid from generate_series(1, 2) n;
insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at) values
  ('0153d000-0000-0000-0000-000000000001', 'qkit', '90d', now()),
  ('0153d000-0000-0000-0000-000000000002', 'qkit', '90d', now());

insert into qkit.booths (id, vendor_id, name, short_code, menu_items) values
  ('0153d000-0000-0000-0000-0000000000b1', '0153d000-0000-0000-0000-000000000001',
   'Key booth', 'wkKey001',
   '[{"id":"coffee","name":"Coffee","available":true,"price_cents":1000,"stock":5,
      "option_groups":[{"label":"Size","choices":[{"label":"Large","price_delta_cents":100}]}]}]'),
  ('0153d000-0000-0000-0000-0000000000b2', '0153d000-0000-0000-0000-000000000001',
   'Second booth', 'wkKey002',
   '[{"id":"coffee","name":"Coffee","available":true,"price_cents":1000}]');

insert into qkit.discount_codes (vendor_id, code, kind, value, max_uses, active) values
  ('0153d000-0000-0000-0000-000000000001', 'ONCE', 'percent', 10, 1, true);

select is(
  (select count(*)::int from pg_proc
   where pronamespace = 'qkit'::regnamespace and proname = 'place_walkup_order'),
  1, 'only one place_walkup_order signature exists');
select ok(not has_function_privilege('anon',
  'qkit.place_walkup_order(uuid, text, jsonb, boolean, text, text, boolean, uuid)', 'EXECUTE'),
  'anon cannot execute place_walkup_order');
select ok(has_function_privilege('authenticated',
  'qkit.place_walkup_order(uuid, text, jsonb, boolean, text, text, boolean, uuid)', 'EXECUTE'),
  'a signed-in vendor can execute place_walkup_order');

create temporary table placed (attempt text primary key, result jsonb);
grant all on placed to authenticated;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"0153d000-0000-0000-0000-000000000001","role":"authenticated"}', true);

insert into placed values ('first', qkit.place_walkup_order(
  '0153d000-0000-0000-0000-0000000000b1', 'Keyed',
  '[{"menuItemId":"coffee","quantity":"2","junk":"x","name":"Forged","price_cents":1,
     "options":[{"group":"Size","choice":"Large","extra":true}]}]',
  false, null, 'ONCE', false, '0153d000-0000-0000-0000-00000000aaaa'));
insert into placed values ('again', qkit.place_walkup_order(
  '0153d000-0000-0000-0000-0000000000b1', 'Keyed',
  '[{"menuItemId":"coffee","quantity":2}]',
  false, null, 'ONCE', false, '0153d000-0000-0000-0000-00000000aaaa'));
insert into placed values ('other booth', qkit.place_walkup_order(
  '0153d000-0000-0000-0000-0000000000b2', 'Elsewhere',
  '[{"menuItemId":"coffee","quantity":1}]',
  false, null, null, false, '0153d000-0000-0000-0000-00000000aaaa'));
insert into placed values ('no key 1', qkit.place_walkup_order(
  '0153d000-0000-0000-0000-0000000000b2', 'Unkeyed',
  '[{"menuItemId":"coffee","quantity":1}]'));
insert into placed values ('no key 2', qkit.place_walkup_order(
  '0153d000-0000-0000-0000-0000000000b2', 'Unkeyed',
  '[{"menuItemId":"coffee","quantity":1}]'));

select set_config('request.jwt.claims',
  '{"sub":"0153d000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_like(
  $$ select qkit.place_walkup_order('0153d000-0000-0000-0000-0000000000b1', 'Theirs',
       '[{"menuItemId":"coffee","quantity":1}]', false, null, null, false,
       '0153d000-0000-0000-0000-00000000aaaa') $$,
  '%ORDER_UNAUTHORIZED%', 'another vendor cannot read an order back by its key');

reset role;

select is(
  (select result->>'access_token' from placed where attempt = 'again'),
  (select result->>'access_token' from placed where attempt = 'first'),
  'a repeat returns the first order');
select is(
  (select result->>'order_number' from placed where attempt = 'again'),
  (select result->>'order_number' from placed where attempt = 'first'),
  'a repeat returns the first number');
select is(
  (select string_agg(result->>'replayed', ',' order by attempt) from placed
   where attempt in ('again', 'first')),
  'true,false', 'only the repeat is reported as a replay');
select is((select count(*)::int from qkit.orders where customer_name = 'Keyed'),
  1, 'a repeat stores no second order');
select is(
  (qkit.booth_remaining_stock('0153d000-0000-0000-0000-0000000000b1')->>'coffee')::int,
  3, 'a repeat takes no more stock');
select is((select uses from qkit.discount_codes
           where code = 'ONCE' and vendor_id = '0153d000-0000-0000-0000-000000000001'),
  1, 'a repeat spends no second discount use');
select is((select order_seq from qkit.booths
           where id = '0153d000-0000-0000-0000-0000000000b1'),
  1, 'a repeat takes no extra number');
select is((select result->>'replayed' from placed where attempt = 'other booth'),
  'false', 'the same key at another booth is a new order');
select is((select count(*)::int from qkit.orders where customer_name = 'Unkeyed'),
  2, 'without a key every call places an order');

select is(
  (select jsonb_typeof(items->0->'quantity') from qkit.orders where customer_name = 'Keyed'),
  'number', 'quantity is stored as a JSON number');
select is(
  (select items from qkit.orders where customer_name = 'Keyed'),
  '[{"menuItemId":"coffee","name":"Coffee","quantity":2,"price_cents":1100,
     "options":[{"group":"Size","choice":"Large"}]}]'::jsonb,
  'unknown keys are dropped and name and price come from the menu');

select is((select result->>'status' from placed where attempt = 'again'),
  'preparing', 'a repeat reports the order''s status');

update qkit.orders set status = 'cancelled' where customer_name = 'Keyed';
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"0153d000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into placed values ('after cancel', qkit.place_walkup_order(
  '0153d000-0000-0000-0000-0000000000b1', 'Keyed',
  '[{"menuItemId":"coffee","quantity":2}]',
  false, null, null, false, '0153d000-0000-0000-0000-00000000aaaa'));
reset role;

select is(
  (select (result->>'replayed') || ',' || (result->>'status') from placed
   where attempt = 'after cancel'),
  'true,cancelled', 'a repeat of a cancelled order says it is cancelled');
select is((select count(*)::int from qkit.orders where customer_name = 'Keyed'),
  1, 'a repeat of a cancelled order places nothing');

select * from finish();
rollback;
