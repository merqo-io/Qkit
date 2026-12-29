import Form from "next/form";
import Link from "next/link";
import { Ticket } from "lucide-react";
import {
  AdminVendorList,
  parseAdminVendorListParams,
  type AdminSearchParams,
  type DataTableColumn,
} from "@merqo/ui";
import { requireAdmin } from "@/lib/admin/access";
import {
  listVendors,
  loadFailed,
  VENDOR_STATUSES,
  type AdminVendorListRow,
  type VendorFleet,
} from "@/lib/admin-vendors";
import { TIER_LABEL } from "@/lib/plan";
import { Stat } from "../stat";

export const revalidate = 0;

export const metadata = { title: "Vendors" };

const NUMBER = { align: "end", className: "tabular-nums" } as const;

const COLUMNS: DataTableColumn<AdminVendorListRow>[] = [
  {
    header: "Plan",
    cell: (v) => (
      <span className="whitespace-nowrap">
        {TIER_LABEL[v.tier]}
        {v.passHoursLeft !== null && (
          <span className="ml-1.5 inline-flex items-center gap-0.5 text-success">
            <Ticket aria-hidden="true" className="size-3" />
            <span className="sr-only">Event pass, </span>
            {v.passHoursLeft}h
          </span>
        )}
      </span>
    ),
  },
  { header: "7d orders", cell: (v) => v.orders7d, ...NUMBER },
  { header: "Booths", cell: (v) => v.boothCount, ...NUMBER },
  {
    header: "Last order",
    cell: (v) => v.lastOrderAt?.slice(0, 10) ?? "-",
    className: "whitespace-nowrap tabular-nums",
  },
  {
    header: "Joined",
    cell: (v) => v.createdAt.slice(0, 10),
    className: "whitespace-nowrap tabular-nums",
  },
];

function FleetStats({ fleet }: { fleet: VendorFleet }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label="Vendors" value={fleet.total} delay={0} />
      <Stat label="Needs a look" value={fleet.atRisk} delay={60} />
      <Stat label="On a live pass" value={fleet.onPass} delay={120} />
      <Stat
        label="Signups · 7d"
        value={fleet.new7d}
        delta={fleet.signupsChange}
        delay={180}
      />
    </div>
  );
}

export default async function AdminVendorsPage({
  searchParams,
}: {
  searchParams: Promise<AdminSearchParams>;
}) {
  await requireAdmin();
  const state = parseAdminVendorListParams(await searchParams, {
    statuses: VENDOR_STATUSES,
  });
  const result = await listVendors(state).catch(loadFailed);

  return (
    <AdminVendorList
      state={state}
      result={result}
      statuses={VENDOR_STATUSES}
      columns={COLUMNS}
      description="Search by stall name or vendor ID. The most urgent vendors come first."
      LinkComponent={Link}
      FormComponent={Form}
    >
      {result && <FleetStats fleet={result.fleet} />}
    </AdminVendorList>
  );
}
