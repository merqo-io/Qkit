import Form from "next/form";
import Link from "next/link";
import { AdminActivityPage, parseAdminActivityParams } from "@merqo/ui";
import { requireAdmin } from "@/lib/admin/access";
import { listActivity } from "@/lib/admin-activity";
import { admin, LEGACY_ACTIONS } from "@/lib/admin-manifest";

export const revalidate = 0;

export const metadata = { title: "Activity" };

export default async function AdminActivityLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();
  const state = parseAdminActivityParams(await searchParams, admin, {
    legacyActions: LEGACY_ACTIONS,
    vendorFilter: true,
  });
  const result = await listActivity(state);

  return (
    <AdminActivityPage
      manifest={admin}
      legacyActions={LEGACY_ACTIONS}
      state={state}
      result={result}
      vendorName={result?.vendorName}
      targetLabel="Target"
      description="Dates are Singapore days."
      LinkComponent={Link}
      FormComponent={Form}
    />
  );
}
