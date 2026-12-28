/**
 * What each migration from 0100 onward leaves behind in the qkit schema, as
 * markers the /admin/schema probe can see. Migrations are applied by hand, so
 * this list is the only record of "migration N ran" that survives drift.
 *
 * Add one entry per new migration (a test enforces it). Pick a marker that the
 * migration creates and later migrations do not remove; when a later migration
 * drops it, assert the absence instead. Use `unverifiable` only when nothing in
 * the catalog proves the migration ran (function body edits, data backfills,
 * privilege changes) and say why.
 */
export type SchemaMarker =
  | { kind: "table"; table: string }
  | { kind: "noTable"; table: string }
  | { kind: "column"; table: string; column: string }
  | { kind: "noColumn"; table: string; column: string }
  | { kind: "function"; name: string; argsInclude?: string }
  | { kind: "noFunction"; name: string; argsInclude?: string }
  | { kind: "enumValue"; type: string; value: string }
  | { kind: "index"; name: string }
  | { kind: "constraint"; name: string }
  | { kind: "trigger"; name: string }
  | { kind: "cronJob"; name: string }
  | { kind: "unverifiable"; reason: string };

export type MigrationExpectation = {
  file: string;
  markers: SchemaMarker[];
};

const BODY_ONLY = "Replaces a function body; the catalog shows no difference.";

export const MIGRATION_EXPECTATIONS: Record<string, MigrationExpectation> = {
  // Older than the cut-off, listed because it schedules a job the page reports.
  "0097": {
    file: "0097_scheduled_order_sweep",
    markers: [
      { kind: "function", name: "sweep_stale_orders" },
      { kind: "cronJob", name: "qkit-sweep-stale-orders" },
    ],
  },
  "0100": {
    file: "0100_atomic_board_settings_patch",
    markers: [{ kind: "function", name: "patch_board_settings" }],
  },
  "0101": {
    file: "0101_atomic_booth_creation_cap",
    markers: [{ kind: "trigger", name: "booths_enforce_creation_cap" }],
  },
  "0102": {
    file: "0102_scoped_admin_membership",
    markers: [
      { kind: "unverifiable", reason: "Redefines is_admin; same signature." },
    ],
  },
  "0103": {
    file: "0103_audit_truncate_privileges",
    markers: [
      {
        kind: "unverifiable",
        reason:
          "Revokes TRUNCATE on two tables; the probe reads no table grants.",
      },
    ],
  },
  "0104": {
    file: "0104_booth_pickup_scan_enabled",
    markers: [
      { kind: "column", table: "booths", column: "pickup_scan_enabled" },
    ],
  },
  "0105": {
    file: "0105_order_push_subscriptions",
    markers: [{ kind: "table", table: "order_push_subscriptions" }],
  },
  "0106": {
    file: "0106_booth_start_new_service",
    markers: [
      { kind: "column", table: "booths", column: "cap_reset_at" },
      { kind: "function", name: "start_new_service" },
    ],
  },
  "0107": {
    file: "0107_printing_requires_vendor_start",
    markers: [
      { kind: "trigger", name: "orders_require_vendor_start_for_printing" },
    ],
  },
  "0108": {
    file: "0108_ops_events",
    markers: [
      { kind: "table", table: "ops_events" },
      { kind: "cronJob", name: "qkit-ops-events-purge" },
    ],
  },
  "0109": {
    file: "0109_fk_indexes",
    markers: [
      { kind: "index", name: "admin_audit_admin_id_idx" },
      { kind: "index", name: "feedback_vendor_id_idx" },
      { kind: "index", name: "order_status_events_actor_idx" },
    ],
  },
  "0110": {
    file: "0110_booth_service_starts",
    markers: [{ kind: "table", table: "booth_service_starts" }],
  },
  "0111": {
    file: "0111_order_limiter_hardening",
    markers: [{ kind: "unverifiable", reason: BODY_ONLY }],
  },
  "0112": {
    file: "0112_vendor_entitlements",
    markers: [{ kind: "table", table: "vendor_entitlements" }],
  },
  "0113": {
    file: "0113_entitlement_helpers",
    markers: [{ kind: "function", name: "vendor_effective_tier" }],
  },
  "0114": {
    file: "0114_menu_caps",
    markers: [{ kind: "trigger", name: "booths_enforce_menu_caps" }],
  },
  "0115": {
    file: "0115_entitlements_backfill",
    markers: [{ kind: "unverifiable", reason: "Data backfill only." }],
  },
  "0116": {
    file: "0116_drop_local_billing",
    markers: [
      { kind: "noTable", table: "licenses" },
      { kind: "noTable", table: "pricing" },
      { kind: "noColumn", table: "vendors", column: "plan" },
    ],
  },
  "0117": {
    file: "0117_vendor_cups_between",
    markers: [{ kind: "function", name: "vendor_cups_between" }],
  },
  "0118": {
    file: "0118_order_idempotency_purge",
    markers: [
      { kind: "function", name: "purge_order_idempotency_keys" },
      { kind: "cronJob", name: "qkit-order-idempotency-purge" },
    ],
  },
  "0119": {
    file: "0119_proof_storage_deletions",
    markers: [
      {
        kind: "unverifiable",
        reason: "Its table and trigger were dropped again by 0141.",
      },
    ],
  },
  "0120": {
    file: "0120_item_stock_service_window",
    markers: [{ kind: "unverifiable", reason: BODY_ONLY }],
  },
  "0121": {
    file: "0121_item_counts_toward_booth_limit",
    markers: [{ kind: "function", name: "booth_limit_excluded_ids" }],
  },
  "0122": {
    file: "0122_help_feedback",
    markers: [{ kind: "table", table: "help_feedback" }],
  },
  "0123": {
    file: "0123_vendor_showcase",
    markers: [
      { kind: "column", table: "vendors", column: "showcase_on_landing" },
      { kind: "function", name: "get_showcase_vendors" },
    ],
  },
  "0124": {
    file: "0124_help_feedback_counts",
    markers: [{ kind: "function", name: "help_feedback_counts" }],
  },
  "0125": {
    file: "0125_modifier_groups",
    markers: [
      { kind: "column", table: "booths", column: "modifier_groups" },
      { kind: "column", table: "booths", column: "menu_revision" },
    ],
  },
  "0126": {
    file: "0126_pricing_2027_gates",
    markers: [{ kind: "function", name: "booth_pro_gates_active" }],
  },
  "0127": {
    file: "0127_order_page_shows_sold_out_items",
    markers: [{ kind: "unverifiable", reason: BODY_ONLY }],
  },
  "0128": {
    file: "0128_board_settings_show_unpaid_border",
    markers: [{ kind: "unverifiable", reason: BODY_ONLY }],
  },
  "0129": {
    file: "0129_discount_codes",
    markers: [
      { kind: "table", table: "discount_codes" },
      { kind: "column", table: "orders", column: "discount_cents" },
    ],
  },
  "0130": {
    file: "0130_item_min_order_qty",
    markers: [{ kind: "trigger", name: "orders_min_order_qty" }],
  },
  "0131": {
    file: "0131_order_ready_email",
    markers: [
      {
        kind: "unverifiable",
        reason: "Its table and trigger were dropped again by 0137.",
      },
    ],
  },
  "0132": {
    file: "0132_discount_release_by_id",
    markers: [
      { kind: "column", table: "orders", column: "discount_code_id" },
      { kind: "index", name: "orders_discount_code_id_idx" },
    ],
  },
  "0133": {
    file: "0133_board_settings_show_ready_column",
    markers: [{ kind: "unverifiable", reason: BODY_ONLY }],
  },
  "0134": {
    file: "0134_booth_codes_free_item",
    markers: [
      { kind: "column", table: "discount_codes", column: "item_id" },
      { kind: "column", table: "orders", column: "discount_label" },
      { kind: "constraint", name: "discount_codes_shape_check" },
    ],
  },
  "0135": {
    file: "0135_board_settings_show_customer_name_on_display",
    markers: [{ kind: "unverifiable", reason: BODY_ONLY }],
  },
  "0136": {
    file: "0136_order_ready_notifications",
    markers: [{ kind: "table", table: "order_ready_notifications" }],
  },
  "0137": {
    file: "0137_drop_order_ready_emails",
    markers: [{ kind: "noTable", table: "order_ready_emails" }],
  },
  "0138": {
    file: "0138_freeze_discount_code_id",
    markers: [{ kind: "unverifiable", reason: BODY_ONLY }],
  },
  "0139": {
    file: "0139_walkup_discount_code",
    markers: [
      {
        kind: "function",
        name: "place_walkup_order",
        argsInclude: "p_discount_code",
      },
    ],
  },
  "0140": {
    file: "0140_queue_legacy_proof_files",
    markers: [
      {
        kind: "unverifiable",
        reason: "Data change only; its table was dropped again by 0141.",
      },
    ],
  },
  "0141": {
    file: "0141_drop_legacy_proof_storage",
    markers: [
      { kind: "noTable", table: "proof_storage_deletions" },
      { kind: "noTable", table: "payments" },
      { kind: "noColumn", table: "orders", column: "payment_proof_path" },
    ],
  },
  "0142": {
    file: "0142_auto_clear_skip_pickup_scan",
    markers: [
      {
        kind: "unverifiable",
        reason: "Redefines sweep_stale_orders; same signature.",
      },
    ],
  },
  "0143": {
    file: "0143_order_cancel_reason",
    markers: [
      { kind: "column", table: "orders", column: "cancel_reason" },
      { kind: "index", name: "orders_counter_pending_created_idx" },
    ],
  },
  "0144": {
    file: "0144_board_settings_pending_expire",
    markers: [{ kind: "unverifiable", reason: BODY_ONLY }],
  },
  "0145": {
    file: "0145_admin_schema_probe",
    markers: [{ kind: "function", name: "admin_schema_probe" }],
  },
  "0146": {
    file: "0146_revoke_helper_function_execute",
    markers: [
      {
        kind: "unverifiable",
        reason:
          "Only changes function grants; the Grants section checks those.",
      },
    ],
  },
  "0147": {
    file: "0147_order_arrived_at",
    markers: [{ kind: "column", table: "orders", column: "arrived_at" }],
  },
  "0148": {
    file: "0148_vendor_card_theme",
    markers: [{ kind: "column", table: "vendors", column: "card_theme" }],
  },
  "0149": {
    file: "0149_board_settings_more_sounds",
    markers: [{ kind: "unverifiable", reason: BODY_ONLY }],
  },
  "0150": {
    file: "0150_pro_gate_db_hardening",
    markers: [{ kind: "trigger", name: "booths_enforce_active_cap" }],
  },
  "0151": {
    file: "0151_order_pay_code",
    markers: [
      { kind: "column", table: "orders", column: "pay_code" },
      { kind: "index", name: "orders_pay_code_day_uniq" },
    ],
  },
  "0152": {
    file: "0152_orders_is_test",
    markers: [
      { kind: "column", table: "orders", column: "is_test" },
      {
        kind: "function",
        name: "place_walkup_order",
        argsInclude: "p_is_test",
      },
    ],
  },
  "0153": {
    file: "0153_walkup_order_idempotency",
    markers: [
      {
        kind: "function",
        name: "place_walkup_order",
        argsInclude: "p_idempotency_key",
      },
    ],
  },
  "0154": {
    file: "0154_server_only_ordering",
    markers: [{ kind: "function", name: "rate_limit_reached" }],
  },
  "0155": {
    file: "0155_payment_check_cron",
    markers: [
      { kind: "table", table: "job_heartbeats" },
      { kind: "function", name: "request_payment_check" },
      { kind: "cronJob", name: "qkit-payment-check" },
    ],
  },
  "0156": {
    file: "0156_customer_status_rpcs",
    markers: [
      { kind: "function", name: "customer_order_status" },
      { kind: "function", name: "booth_first_order_numbers" },
      { kind: "index", name: "orders_booth_open_idx" },
    ],
  },
  "0157": {
    file: "0157_cron_health",
    markers: [
      { kind: "function", name: "purge_cron_run_history" },
      { kind: "cronJob", name: "qkit-cron-history-purge" },
    ],
  },
  "0158": {
    file: "0158_order_events_items",
    markers: [
      {
        kind: "unverifiable",
        reason:
          "Replaces a function body, a trigger's events and privileges; the probe sees none of them.",
      },
    ],
  },
  "0159": {
    file: "0159_arrival_confirm_method",
    markers: [
      { kind: "column", table: "booths", column: "arrival_confirm_method" },
    ],
  },
};

/**
 * RPCs the app calls through the anon or authenticated client, and so must
 * stay executable. Anything else those roles can execute is a warning.
 * Sources: 0033 and 0041 (explicit grants), 0042, 0088/0089 (walk-up orders are
 * authenticated only), 0091, 0095 (hardening revokes) and later grants.
 */
export const PUBLIC_RPCS: readonly string[] = [
  "get_booth_for_order",
  "submit_feedback",
  "get_showcase_vendors",
  "booth_cups_today",
  "booth_cups_left",
  "booth_limit_excluded_ids",
  "booth_servable",
];

export const AUTHENTICATED_ONLY_RPCS: readonly string[] = [
  "place_walkup_order",
  "patch_board_settings",
  "start_new_service",
  "regenerate_short_code",
  "is_admin",
  "help_feedback_counts",
  "can_create_discount_codes",
  // Evaluated as the caller by the booths INSERT policy (0039).
  "can_create_booth",
  // Column default of booths.short_code, evaluated as the inserting vendor.
  "gen_short_code",
  // Called by the dashboard walk-up menu action with the vendor session.
  "booth_remaining_stock",
];
