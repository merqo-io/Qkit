"use client";

import { useEffect, useOptimistic, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DownloadButton,
  SearchField,
  SegmentedControl,
  downloadCsv,
} from "@merqo/ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@merqo/ui/primitives";
import { toast } from "sonner";
import { useNavPending } from "../insights/nav-pending";
import {
  SEARCH_MAX_LENGTH,
  STATEMENT_CHIPS,
  chipOf,
  type StatementChip,
  chipOverrides,
  drilldownRangeLabel,
  historySearchParams,
  type HistoryFilters,
} from "@/lib/vendor-orders/filters";

const RANGE_OPTIONS = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "all", label: "All" },
];

const ALL_BOOTHS = "all";
const SEARCH_DEBOUNCE_MS = 350;

function hrefFor(
  filters: HistoryFilters,
  overrides: Partial<HistoryFilters>,
): string {
  const qs = historySearchParams(filters, { page: 1, ...overrides });
  qs.set("view", "orders");
  return `/dashboard/insights?${qs.toString()}`;
}

export function HistoryControls({
  filters,
  booths,
}: {
  filters: HistoryFilters;
  booths: { id: string; name: string }[];
}) {
  const router = useRouter();
  const nav = useNavPending();
  const [shown, setShown] = useOptimistic(filters);
  const [q, setQ] = useState(filters.q ?? "");
  const lastSearched = useRef(filters.q ?? "");
  const drilldownLabel = drilldownRangeLabel(shown);
  const customDates = Boolean(
    shown.fromDate || shown.toDate || shown.sinceIso || shown.untilIso,
  );
  const activeChip = chipOf(shown);

  function go(overrides: Partial<HistoryFilters>) {
    const href = hrefFor(shown, overrides);
    if (!nav) {
      router.push(href);
      return;
    }
    nav.navigate(href, () => setShown({ ...shown, page: 1, ...overrides }));
  }

  useEffect(() => {
    const next = q.trim();
    if (next === lastSearched.current) return;
    const timer = setTimeout(() => {
      lastSearched.current = next;
      go({ q: next || undefined });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a changed query should re-arm the debounce timer
  }, [q]);

  async function downloadStatement() {
    const qs = historySearchParams(filters, { page: 1 }).toString();
    const res = await fetch(`/dashboard/completed/statement?${qs}`);
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || res.redirected || !type.startsWith("text/csv")) {
      throw new Error(`statement export failed: ${res.status}`);
    }
    downloadCsv("qkit-statement.csv", await res.text());
  }

  return (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      <form
        role="search"
        className="w-full sm:max-w-xs sm:flex-1"
        onSubmit={(e) => {
          e.preventDefault();
          lastSearched.current = q.trim();
          go({ q: q.trim() || undefined });
        }}
      >
        <SearchField
          aria-label="Search orders"
          placeholder="Order #, item or amount"
          maxLength={SEARCH_MAX_LENGTH}
          value={q}
          onValueChange={setQ}
        />
      </form>
      <Select
        value={customDates ? "custom" : shown.range}
        onValueChange={(range) =>
          go({
            range: range as HistoryFilters["range"],
            fromDate: undefined,
            toDate: undefined,
            sinceIso: undefined,
            untilIso: undefined,
          })
        }
      >
        <SelectTrigger
          aria-label="Date range"
          className="min-h-11 flex-1 rounded-lg text-sm sm:w-auto sm:flex-none"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {customDates && (
            <SelectItem value="custom" disabled>
              {drilldownLabel ?? "Custom dates"}
            </SelectItem>
          )}
          {RANGE_OPTIONS.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {booths.length > 1 && (
        <Select
          value={shown.boothId ?? ALL_BOOTHS}
          onValueChange={(id) =>
            go({ boothId: id === ALL_BOOTHS ? undefined : id })
          }
        >
          <SelectTrigger
            aria-label="Filter by booth"
            className="min-h-11 flex-1 rounded-lg text-sm sm:w-auto sm:flex-none"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_BOOTHS}>All booths</SelectItem>
            {booths.map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <DownloadButton
        label="Download statement"
        pendingLabel="Preparing"
        onDownload={downloadStatement}
        onError={() => toast.error("Couldn't download the statement.")}
        className="min-h-11 shrink-0"
      />
      <div className="w-full overflow-x-auto 2xl:w-auto">
        <SegmentedControl
          ariaLabel="Filter orders"
          size="sm"
          optionClassName="[@media(pointer:coarse)]:min-h-11"
          options={STATEMENT_CHIPS.map((chip) => ({
            label: chip.label,
            value: chip.id,
          }))}
          value={activeChip}
          onChange={(id: StatementChip) => go(chipOverrides(id))}
        />
      </div>
    </div>
  );
}
