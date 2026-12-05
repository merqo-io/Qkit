-- Migration 0137 removed the ready-email table: receipts are sent at once and
-- no customer address is stored.
BEGIN;
SELECT plan(3);

SELECT hasnt_table('qkit', 'order_ready_emails', 'order_ready_emails is gone');
SELECT hasnt_function(
  'qkit',
  'drop_finished_order_ready_emails',
  'its cleanup function is gone'
);
SELECT is(
  (SELECT count(*)::int FROM pg_trigger
    WHERE tgname = 'orders_drop_finished_ready_emails'),
  0,
  'its trigger on orders is gone'
);

SELECT * FROM finish();
ROLLBACK;
