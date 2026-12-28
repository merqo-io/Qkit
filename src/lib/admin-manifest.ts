import { defineAdmin, type AdminLegacyAction } from "@merqo/ui";

/** What QKit adds to the staff portal: its sections and staff actions. */
export const admin = defineAdmin({
  kit: "qkit",
  sections: [
    { id: "orders", label: "Orders", href: "/admin/orders" },
    { id: "events", label: "Events", href: "/admin/events" },
    { id: "feedback", label: "Feedback", href: "/admin/feedback" },
    { id: "schema", label: "Schema", href: "/admin/schema" },
  ],
  capabilities: {
    "qkit.support.resolve": { label: "Resolve help request", risk: "low" },
    // Both are seen by the public, so staff confirm before they change.
    "qkit.banner.set": { label: "Save banner", risk: "medium" },
    "qkit.vendor.showcase": {
      label: "Change landing page listing",
      risk: "medium",
    },
  },
});

/**
 * Names the audit log holds that no staff capability covers: what vendors and
 * merqo write, and names that only older rows carry. Dropping one hides it from
 * the Activity filter.
 */
export const LEGACY_ACTIONS: AdminLegacyAction[] = [
  { name: "resolve_support_message", label: "Help request resolved" },
  { name: "set_banner", label: "Banner changed" },
  { name: "set_vendor_showcase", label: "Landing page listing changed" },
  { name: "merqo_vendor_provision", label: "Vendor provisioned (merqo)" },
  { name: "advance_order_status", label: "Order advanced (vendor)" },
  { name: "revert_order_advance", label: "Order advance undone (vendor)" },
  {
    name: "restore_completed_order",
    label: "Completed order restored (vendor)",
  },
  { name: "cancel_order", label: "Order cancelled (vendor)" },
  { name: "no_show_order", label: "Order marked no-show (vendor)" },
  { name: "confirm_order_payment", label: "Payment confirmed (vendor)" },
  { name: "decline_order_payment", label: "Payment declined (vendor)" },
  {
    name: "confirm_payment_and_start",
    label: "Payment confirmed and order started (vendor)",
  },
  { name: "set_plan", label: "Vendor plan changed" },
  { name: "grant_pass", label: "Event pass granted" },
  { name: "revoke_pass", label: "Event pass revoked" },
  { name: "set_pricing", label: "Pricing updated" },
  { name: "resolve_purchase_request", label: "Purchase request resolved" },
];
