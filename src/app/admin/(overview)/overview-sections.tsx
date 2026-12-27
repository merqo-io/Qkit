import Link from "next/link";
import {
  AuditLogTable,
  EmptyState,
  type AdminOverviewProps,
  type AuditLogEntry,
} from "@merqo/ui";
import { Paginated } from "@/components/widgets/paginated";
import { admin, LEGACY_ACTIONS } from "@/lib/admin-manifest";
import type { PlatformSettingsConfig } from "@/lib/platform-settings";
import { BannerForm } from "../banner-form";
import { StuckOrdersSection } from "../stuck-orders-section";
import {
  ATTENTION_PREVIEW,
  atLeast,
  HelpRequestBody,
  type HelpInbox,
  type StuckQueue,
} from "./attention-items";
import { funnelRows, UNAVAILABLE } from "./overview-numbers";

const ACTIVITY_SHOWN = 8;

function actionLabel(name: string): string {
  const capabilities: Record<string, { label: string }> = admin.capabilities;
  return (
    capabilities[name]?.label ??
    LEGACY_ACTIONS.find((a) => a.name === name)?.label ??
    name
  );
}

export function RecentActivity({ rows }: { rows: AuditLogEntry[] | null }) {
  if (!rows) {
    return (
      <EmptyState
        size="compact"
        role="alert"
        title="Recent activity could not be loaded."
      />
    );
  }
  return (
    <AuditLogTable
      entries={rows.slice(0, ACTIVITY_SHOWN)}
      targetLabel="Target"
      LinkComponent={Link}
      formatAction={actionLabel}
    />
  );
}

export function shortcutGroups({
  help,
  stuck,
  funnel,
  landingClicks,
}: {
  help: HelpInbox | null;
  stuck: StuckQueue | null;
  funnel: ReturnType<typeof funnelRows>;
  landingClicks: number | null;
}): NonNullable<AdminOverviewProps["shortcuts"]> {
  return [
    {
      title: "Open work",
      items: [
        {
          label: "Open help requests",
          value: help ? atLeast(help.rows.length, help.capped) : UNAVAILABLE,
        },
        {
          label: "Stuck orders",
          value: stuck ? stuck.orders.length : UNAVAILABLE,
        },
      ],
    },
    {
      title: "Activation, signups in the last 30 days",
      items: [
        ...funnel,
        {
          label: "Landing CTA clicks, all time",
          value: landingClicks ?? UNAVAILABLE,
        },
      ],
    },
    {
      title: "Staff tools",
      items: [
        {
          label: "Open the activity log",
          value: null,
          href: "/admin/activity",
        },
        { label: "Open schema check", value: null, href: "/admin/schema" },
      ],
    },
  ];
}

/** The help requests past the ones the attention list shows. */
export function MoreHelpRequests({ help }: { help: HelpInbox | null }) {
  const rows = help?.rows.slice(ATTENTION_PREVIEW) ?? [];
  if (rows.length === 0) return null;
  return (
    <section id="help-requests" className="space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        More help requests · {atLeast(rows.length, !!help?.capped)}
      </h2>
      <Paginated pageSize={6} className="grid gap-2 lg:grid-cols-2">
        {rows.map((m) => (
          <div key={m.id} className="rounded-xl border px-4 py-3 text-sm">
            <Link
              href={`/admin/vendors/${m.user_id}`}
              className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
            >
              {m.vendorName}
            </Link>
            <p className="text-muted-foreground">
              <HelpRequestBody request={m} />
            </p>
          </div>
        ))}
      </Paginated>
    </section>
  );
}

export function MoreStuckOrders({ stuck }: { stuck: StuckQueue | null }) {
  if (!stuck) return null;
  return (
    <StuckOrdersSection
      id="stuck-orders"
      title="More stuck orders"
      stuckOrders={stuck.orders.slice(ATTENTION_PREVIEW)}
      boothNameById={stuck.boothNameById}
      fallbackName={stuck.fallbackName}
    />
  );
}

/** `null` settings means the read failed. */
export function BannerSection({
  settings,
}: {
  settings: PlatformSettingsConfig | null;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Platform banner
      </h2>
      {settings ? (
        <BannerForm initial={settings} />
      ) : (
        // Saving a form filled with defaults would replace the live banner.
        <EmptyState
          size="compact"
          role="alert"
          title="Banner settings could not be loaded."
        />
      )}
    </section>
  );
}
