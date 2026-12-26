-- 0158: the events StockKit and LoopKit read from merqo.kit_events.
begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email)
values ('01580000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'order-events@test.local');
insert into qkit.vendors (id) values ('01580000-0000-0000-0000-000000000001');
insert into qkit.booths (id, vendor_id, name, short_code, menu_items) values
  ('01580000-0000-0000-0000-0000000000b1', '01580000-0000-0000-0000-000000000001',
   'Events', 'events01',
   '[{"id":"tea","name":"Tea","available":true,"price_cents":300},
     {"id":"bun","name":"Bun","available":true,"price_cents":200}]');

select ok(not has_function_privilege('anon', 'qkit.emit_order_completed()', 'EXECUTE'),
  'anonymous callers cannot execute the trigger function');
select ok(not has_function_privilege('authenticated', 'qkit.emit_order_completed()', 'EXECUTE'),
  'signed-in callers cannot execute the trigger function');

-- A standalone qkit database has no merqo integration.
create schema if not exists merqo;
drop function if exists merqo.emit_metric(uuid, text, text, jsonb);
select lives_ok(
  $$ insert into qkit.orders (id, booth_id, customer_name, items, total_cents, status)
     values ('01580000-0000-0000-0000-0000000000f0', '01580000-0000-0000-0000-0000000000b1',
             'No merqo', '[{"menuItemId":"tea","quantity":1}]', 300, 'completed') $$,
  'a missing emit_metric does not block a completed insert');
select lives_ok(
  $$ update qkit.orders set status = 'ready'
     where id = '01580000-0000-0000-0000-0000000000f0' $$,
  'a missing emit_metric does not block an undo');
select lives_ok(
  $$ update qkit.orders set status = 'completed'
     where id = '01580000-0000-0000-0000-0000000000f0' $$,
  'a missing emit_metric does not block completion');

create temporary table event_calls (
  seq serial, vendor_id uuid, kit_slug text, event_type text, data jsonb
);
create function merqo.emit_metric(uuid, text, text, jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  insert into pg_temp.event_calls (vendor_id, kit_slug, event_type, data)
  values ($1, $2, $3, $4);
end;
$$;

insert into qkit.orders (id, booth_id, customer_name, items, total_cents)
values ('01580000-0000-0000-0000-0000000000f1', '01580000-0000-0000-0000-0000000000b1',
        'Private Name',
        '[{"menuItemId":"tea","quantity":2},
          {"menuItemId":"bun","quantity":1},
          {"menuItemId":"tea","quantity":1}]', 1100);
update qkit.orders set status = 'preparing'
where id = '01580000-0000-0000-0000-0000000000f1';
update qkit.orders set status = 'ready'
where id = '01580000-0000-0000-0000-0000000000f1';
select is((select count(*)::int from event_calls), 0,
  'a pending insert and unrelated status changes emit nothing');

update qkit.orders set status = 'completed'
where id = '01580000-0000-0000-0000-0000000000f1';
update qkit.orders set status = 'completed'
where id = '01580000-0000-0000-0000-0000000000f1';
select results_eq(
  $$ select vendor_id, kit_slug, event_type from event_calls $$,
  $$ values ('01580000-0000-0000-0000-000000000001'::uuid, 'qkit', 'order_completed') $$,
  'completion emits once, even when the row is saved as completed again');
select is(
  (select data - 'emitted_at' from event_calls),
  '{"order_id":"01580000-0000-0000-0000-0000000000f1",
    "booth_id":"01580000-0000-0000-0000-0000000000b1",
    "is_test":false,
    "items":[{"menu_item_id":"bun","qty":1},{"menu_item_id":"tea","qty":3}]}'::jsonb,
  'the payload pools quantities per item and has no personal data');
select ok(
  (select (data->>'emitted_at')::timestamptz between transaction_timestamp() and clock_timestamp()
   from event_calls),
  'emitted_at is the wall clock at emit time');

update qkit.orders set status = 'ready'
where id = '01580000-0000-0000-0000-0000000000f1';
update qkit.orders set status = 'completed'
where id = '01580000-0000-0000-0000-0000000000f1';
select results_eq(
  $$ select event_type from event_calls order by seq $$,
  $$ values ('order_completed'), ('order_uncompleted'), ('order_completed') $$,
  'complete, undo, complete emits three events');
select ok(
  (select bool_and(later) from (
     select (data->>'emitted_at')::timestamptz
              > lag((data->>'emitted_at')::timestamptz) over (order by seq) as later
     from event_calls) as ordered),
  'emitted_at increases across the events of one order');
select is(
  (select count(distinct data - 'emitted_at')::int from event_calls), 1,
  'order_uncompleted carries the same payload as order_completed');

truncate event_calls;
update qkit.orders set status = 'cancelled'
where id = '01580000-0000-0000-0000-0000000000f1';
select results_eq(
  $$ select event_type from event_calls $$,
  $$ values ('order_uncompleted') $$,
  'cancelling a completed order emits order_uncompleted');

truncate event_calls;
-- Only a test order can hold a line with no item id: the stock counter rejects
-- one on any other order.
insert into qkit.orders (id, booth_id, customer_name, items, total_cents, status, is_test)
values ('01580000-0000-0000-0000-0000000000f2', '01580000-0000-0000-0000-0000000000b1',
        'Test order', '[{"menuItemId":"tea","quantity":1},{"quantity":4}]', 300, 'completed', true);
select results_eq(
  $$ select event_type, (data->>'is_test')::boolean from event_calls $$,
  $$ values ('order_completed', true) $$,
  'an insert as completed emits, and a test order says so');
select is(
  (select data->'items' from event_calls),
  '[{"menu_item_id":"tea","qty":1}]'::jsonb,
  'a line without an item id is left out');

-- The stock triggers would reject this data on insert, before the event runs.
alter table qkit.orders disable trigger user;
insert into qkit.orders (id, booth_id, customer_name, items, total_cents)
values ('01580000-0000-0000-0000-0000000000f3', '01580000-0000-0000-0000-0000000000b1',
        'Odd data', '[{"menuItemId":"tea","quantity":"lots"}]', 300);
alter table qkit.orders enable trigger user;
truncate event_calls;
select lives_ok(
  $$ update qkit.orders set status = 'completed'
     where id = '01580000-0000-0000-0000-0000000000f3' $$,
  'items that cannot be read do not block completion');
select results_eq(
  $$ select event_type, data from event_calls $$,
  $$ values ('order_completed',
             '{"order_id":"01580000-0000-0000-0000-0000000000f3"}'::jsonb) $$,
  'the event falls back to the order_id payload');

create or replace function merqo.emit_metric(uuid, text, text, jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception 'TEST_METRIC_FAILURE';
end;
$$;
select lives_ok(
  $$ update qkit.orders set status = 'ready'
     where id = '01580000-0000-0000-0000-0000000000f2' $$,
  'a failing order_uncompleted emit does not block the undo');
select is(
  (select status::text from qkit.orders
   where id = '01580000-0000-0000-0000-0000000000f2'),
  'ready', 'the undo is kept');
select throws_like(
  $$ update qkit.orders set status = 'completed'
     where id = '01580000-0000-0000-0000-0000000000f2' $$,
  '%TEST_METRIC_FAILURE%', 'a failing order_completed emit still propagates');

select * from finish();
rollback;
