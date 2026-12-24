-- 0154: the ordering and stock-hold functions are service-role only, a placed
-- order stores known keys with a numeric quantity, both replay branches of
-- place_order say so, and rate_limit_reached reads a bucket without counting.
-- Fixtures roll back with the transaction.
begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email)
values ('0154d000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'server-only@test.local');
insert into qkit.vendors (id) values ('0154d000-0000-0000-0000-000000000001');
insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at)
values ('0154d000-0000-0000-0000-000000000001', 'qkit', '90d', now());

insert into qkit.booths (id, vendor_id, name, short_code, menu_items) values
  ('0154d000-0000-0000-0000-0000000000b1', '0154d000-0000-0000-0000-000000000001',
   'Server booth', 'svOnly01',
   '[{"id":"coffee","name":"Coffee","available":true,"price_cents":1000,
      "option_groups":[{"label":"Size","choices":[{"label":"Large","price_delta_cents":100}]}]}]');

select ok(not has_function_privilege(r.role, f.fn, 'EXECUTE'),
          r.role || ' cannot execute ' || f.fn)
from (values ('anon'), ('authenticated')) as r(role),
     (values ('qkit.place_order(text,text,jsonb,uuid,text,text)'),
             ('qkit.hold_cart(uuid,uuid,jsonb)'),
             ('qkit.booth_availability(uuid,uuid)')) as f(fn);
select ok(has_function_privilege('service_role', f.fn, 'EXECUTE'),
          'service_role can execute ' || f.fn)
from (values ('qkit.place_order(text,text,jsonb,uuid,text,text)'),
             ('qkit.hold_cart(uuid,uuid,jsonb)'),
             ('qkit.booth_availability(uuid,uuid)')) as f(fn);

set local role anon;
select throws_ok(
  $$ select qkit.place_order('svOnly01', 'Direct',
       '[{"menuItemId":"coffee","quantity":1}]',
       '0154d000-0000-0000-0000-0000000000c9') $$,
  '42501', null, 'a direct anon order is refused');
select throws_ok(
  $$ select qkit.hold_cart('0154d000-0000-0000-0000-0000000000b1',
       '0154d000-0000-0000-0000-0000000000e1', '[]') $$,
  '42501', null, 'a direct anon hold is refused');
reset role;

create temporary table placed (attempt text primary key, result jsonb);
grant all on placed to service_role;

set local role service_role;
insert into placed values ('first', qkit.place_order('svOnly01', 'Ada',
  '[{"menuItemId":"coffee","quantity":"2","name":"Forged","price_cents":1,
     "cost_cents":0,"note":"x",
     "options":[{"group":"Size","choice":"Large","price_delta_cents":-999}]}]',
  '0154d000-0000-0000-0000-0000000000c1'));
insert into placed values ('again', qkit.place_order('svOnly01', 'Ada',
  '[{"menuItemId":"coffee","quantity":2}]',
  '0154d000-0000-0000-0000-0000000000c1'));
reset role;

select is((select result->>'replayed' from placed where attempt = 'first'), 'false',
          'a first placement is not a replay');
select is((select result->>'replayed' from placed where attempt = 'again'), 'true',
          'a repeated key reports a replay');
select is((select result->>'access_token' from placed where attempt = 'again'),
          (select result->>'access_token' from placed where attempt = 'first'),
          'the replay returns the first order');
select is(
  (select items from qkit.orders
   where booth_id = '0154d000-0000-0000-0000-0000000000b1'
     and idempotency_key = '0154d000-0000-0000-0000-0000000000c1'),
  '[{"menuItemId":"coffee","name":"Coffee","quantity":2,"price_cents":1100,
     "options":[{"group":"Size","choice":"Large"}]}]'::jsonb,
  'the stored line holds known keys only, from the menu, with a numeric quantity');

-- The second replay branch is reached when another request inserts the same key
-- after the lookup. One session cannot race itself, so a trigger plays the
-- other request at the last moment before the insert.
create function pg_temp.win_the_race() returns trigger language plpgsql as $$
begin
  insert into qkit.orders (booth_id, customer_name, items, total_cents,
                           status, payment_status, idempotency_key)
  values (new.booth_id, 'Winner', new.items, new.total_cents,
          new.status, new.payment_status, new.idempotency_key);
  return new;
end;
$$;
create trigger zz_win_the_race before insert on qkit.orders
  for each row when (new.customer_name = 'Loser')
  execute function pg_temp.win_the_race();

set local role service_role;
insert into placed values ('raced', qkit.place_order('svOnly01', 'Loser',
  '[{"menuItemId":"coffee","quantity":1}]',
  '0154d000-0000-0000-0000-0000000000c2'));
reset role;

select is((select result->>'replayed' from placed where attempt = 'raced'), 'true',
          'losing the insert race reports a replay');
select is(
  (select result->>'access_token' from placed where attempt = 'raced'),
  (select access_token::text from qkit.orders
   where booth_id = '0154d000-0000-0000-0000-0000000000b1'
     and customer_name = 'Winner'),
  'the raced request gets the winning order');
select is(
  (select count(*)::int from qkit.orders
   where booth_id = '0154d000-0000-0000-0000-0000000000b1'),
  2, 'no replay added a row');

-- now() is fixed for the transaction, so the seeded window is the current one.
insert into qkit.rate_limits (key, window_start, count) values
  ('t0154:below', to_timestamp(floor(extract(epoch from now()) / 600) * 600), 9),
  ('t0154:at',    to_timestamp(floor(extract(epoch from now()) / 600) * 600), 10),
  ('t0154:over',  to_timestamp(floor(extract(epoch from now()) / 600) * 600), 11),
  ('t0154:old',   to_timestamp(floor(extract(epoch from now()) / 600) * 600 - 600), 50);

set local role service_role;
select is(qkit.rate_limit_reached('t0154:below', 10, 600), false, 'below the limit');
select is(qkit.rate_limit_reached('t0154:at', 10, 600), true, 'at the limit');
select is(qkit.rate_limit_reached('t0154:over', 10, 600), true, 'over the limit');
select is(qkit.rate_limit_reached('t0154:old', 10, 600), false,
          'a full bucket in an expired window no longer counts');
select is(qkit.rate_limit_reached('t0154:none', 10, 600), false, 'no bucket yet');
reset role;
select is((select count from qkit.rate_limits where key = 't0154:below'), 9,
          'reading a bucket counts no hit');
select ok(not has_function_privilege('anon', 'qkit.rate_limit_reached(text,int,int)', 'EXECUTE'),
          'anon cannot read limiter buckets');
select ok(not has_function_privilege('authenticated', 'qkit.rate_limit_reached(text,int,int)', 'EXECUTE'),
          'authenticated cannot read limiter buckets');
select ok(has_function_privilege('service_role', 'qkit.rate_limit_reached(text,int,int)', 'EXECUTE'),
          'service_role can read limiter buckets');

select * from finish();
rollback;
