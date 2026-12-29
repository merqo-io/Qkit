import Link from "next/link";
import { notFound } from "next/navigation";
import {
  adminActivityHref,
  AdminVendorPage,
  formatMoney,
  type AdminAttentionItem,
  type AdminKeyFact,
} from "@merqo/ui";
import { requireAdmin } from "@/lib/admin/access";
import { admin, LEGACY_ACTIONS } from "@/lib/admin-manifest";
import { loadFailed, loadVendor, type VendorDetail } from "@/lib/admin-vendors";
import { TIER_LABEL } from "@/lib/plan";
import { vendorPanels } from "./panels";
import { ShowcaseToggle } from "./showcase-toggle";
import { VendorWithoutActivity } from "./vendor-without-activity";

export const revalidate = 0;

export const metadata = { title: "Vendor" };

function keyFacts(vendor: VendorDetail): AdminKeyFact[] {
  const { passHoursLeft, daysSinceLastOrder } = vendor;
  const tier = TIER_LABEL[vendor.entitlement.tier];
  const active = vendor.booths.filter((b) => b.isActive).length;
  return [
    {
      label: "Plan",
      value: passHoursLeft === null ? tier : `${tier} · pass ${passHoursLeft}h`,
    },
    { label: "Orders", value: vendor.orderCount },
    { label: "Revenue", value: formatMoney(vendor.revenueCents) },
    { label: "Booths active", value: `${active}/${vendor.booths.length}` },
    {
      label: "Last order",
      value: daysSinceLastOrder === null ? "-" : `${daysSinceLastOrder}d ago`,
    },
  ];
}

function attention(vendor: VendorDetail): AdminAttentionItem[] {
  const items: AdminAttentionItem[] = [];
  const open = vendor.messages.filter((m) => m.status === "open").length;
  if (open > 0) {
    items.push({
      id: "help",
      title: `${open} open help ${open === 1 ? "request" : "requests"}`,
    });
  }
  if (vendor.concerns.includes("expiring")) {
    items.push({
      id: "pass",
      title: `Event pass ends in ${vendor.passHoursLeft}h`,
    });
  }
  if (vendor.concerns.includes("stuck")) {
    items.push({
      id: "stuck",
      title: "Setup has stalled",
      detail: "No booth or no order yet.",
    });
  }
  for (const booth of vendor.booths) {
    if (booth.errors === 0) continue;
    items.push({
      id: booth.id,
      title: `${booth.name}: ${booth.errors} config ${booth.errors === 1 ? "error" : "errors"}`,
      href: `/admin/booths/${booth.id}`,
    });
  }
  return items;
}

export default async function AdminVendorDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id: rawId } = await params;
  const vendor = await loadVendor(rawId).catch(loadFailed);
  if (vendor === undefined) notFound();
  const id = vendor?.id ?? rawId;

  const detail = vendor && {
    name: vendor.name,
    status: vendor.status,
    facts: keyFacts(vendor),
    attention: attention(vendor),
  };
  const actions = vendor && (
    <ShowcaseToggle vendorId={id} initial={vendor.showcased} />
  );
  const panels = vendor ? vendorPanels(vendor) : [];
  const activityHref = adminActivityHref("/admin/activity", {
    action: null,
    from: null,
    to: null,
    page: 1,
    vendor: id,
  });

  if (detail && vendor.activity === null) {
    return (
      <VendorWithoutActivity
        vendor={detail}
        actions={actions}
        panels={panels}
        activityHref={activityHref}
      />
    );
  }

  return (
    <AdminVendorPage
      manifest={admin}
      legacyActions={LEGACY_ACTIONS}
      vendor={
        detail && vendor.activity && { ...detail, activity: vendor.activity }
      }
      actions={actions}
      panels={panels}
      activityHref={activityHref}
      LinkComponent={Link}
    />
  );
}
