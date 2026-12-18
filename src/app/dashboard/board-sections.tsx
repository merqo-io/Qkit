"use client";

import { SegmentedControl } from "@merqo/ui";
import { Alert, AlertDescription, cn } from "@merqo/ui/primitives";
import type { ReactNode } from "react";

import type { BoardOrder } from "@/lib/types";

export type PhoneSection = "incoming" | "preparing" | "ready";

// One board column. Below `lg` the three share one narrow column, so only the
// one the SectionSwitcher selected shows; a class hides it so the same markup
// serves both layouts and nothing depends on measuring the viewport.
export function OrderSection({
  label,
  orders,
  hiddenOnPhone = false,
  action,
  empty,
  renderCard,
}: {
  label: string;
  orders: BoardOrder[];
  // A control for the whole column, shown at the end of its header row.
  action?: ReactNode;
  hiddenOnPhone?: boolean;
  empty: ReactNode;
  renderCard: (order: BoardOrder) => ReactNode;
}) {
  return (
    <section className={cn("min-w-0", hiddenOnPhone && "hidden lg:block")}>
      <div className="mb-3 flex min-h-8 pointer-coarse:min-h-11 items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {label} ({orders.length})
        </h2>
        {action}
      </div>
      {orders.length === 0 ? (
        empty
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]">
          {orders.map(renderCard)}
        </div>
      )}
    </section>
  );
}

/**
 * Phone and tablet switch between Incoming, Preparing and Ready.
 *
 * Stacked, the later columns sit under however many cards the earlier ones
 * hold, well past the fold in a rush, and staff read a missing order as the
 * devices being out of sync (Kessie's AAR, issue #3). Each tab carries its
 * count, so none can look empty; the desktop three-column layout has no switch.
 */
export function SectionSwitcher({
  value,
  onChange,
  counts,
  showReady = true,
}: {
  showReady?: boolean;
  value: PhoneSection;
  onChange: (next: PhoneSection) => void;
  counts: Record<PhoneSection, number>;
}) {
  const allTabs: { key: PhoneSection; label: string; count: number }[] = [
    { key: "incoming", label: "Incoming", count: counts.incoming },
    { key: "preparing", label: "Preparing", count: counts.preparing },
    { key: "ready", label: "Ready", count: counts.ready },
  ];
  const tabs = allTabs.filter((tab) => showReady || tab.key !== "ready");
  return (
    <SegmentedControl
      ariaLabel="Which orders to show"
      options={tabs.map((tab) => ({
        value: tab.key,
        label: `${tab.label} (${tab.count})`,
      }))}
      value={value}
      onChange={onChange}
      className="mb-5 flex w-full lg:hidden"
      optionClassName="flex-1 pointer-coarse:min-h-11"
    />
  );
}

// Alert's grid puts bare text in a zero-width column, so the copy sits in an
// AlertDescription; its muted colour is overridden to read as a warning.
export function WarningNotice({
  role = "alert",
  children,
}: {
  role?: "alert" | "status";
  children: ReactNode;
}) {
  return (
    <Alert
      role={role}
      className="mb-5 rounded-xl border-warning/30 bg-warning/10 text-warning"
    >
      <AlertDescription className="text-warning">{children}</AlertDescription>
    </Alert>
  );
}

export function NumbersDegradedBanner() {
  return (
    <WarningNotice>Order numbers may be off. Refresh to retry.</WarningNotice>
  );
}

export function LoadErrorBanner() {
  return (
    <WarningNotice>
      Couldn&apos;t load your current orders. Some in-flight orders may be
      missing. Refresh to try again.
    </WarningNotice>
  );
}
