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
  const shownRef = useRef(shown);
  const qRef = useRef(q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    shownRef.current = shown;
    qRef.current = q;
  });
  const drilldownLabel = drilldownRangeLabel(shown);
  const customDates = Boolean(
    shown.fromDate || shown.toDate || shown.sinceIso || shown.untilIso,
  );
  const activeChip = chipOf(shown);

  const propQ = filters.q ?? "";
  const [seenPropQ, setSeenPropQ] = useState(propQ);
  if (propQ !== seenPropQ) {
    setSeenPropQ(propQ);
    setQ(propQ);
  }
  useEffect(() => {
    lastSearched.current = propQ;
  }, [propQ]);

  function go(overrides: Partial<HistoryFilters>) {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const current = shownRef.current;
    const pendingQ = qRef.current.trim();
    const merged: Partial<HistoryFilters> = {
      q: pendingQ || undefined,
      ...overrides,
    };
    lastSearched.current = (merged.q ?? "").trim();
    const href = hrefFor(current, merged);
    if (!nav) {
      router.push(href);
      return;
    }
    nav.navigate(href, () => setShown({ ...current, page: 1, ...merged }));
  }

  useEffect(() => {
    const next = q.trim();
    if (next === lastSearched.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      go({ q: next || undefined });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a changed query should re-arm the debounce timer
  }, [q]);

  async function downloadStatement() {
    const qs = historySearchParams(shown, { page: 1 }).toString();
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
          go({ q: q.trim() || undefined });
        }}
      >
        <SearchField
          aria-label="Search orders"
          placeholder="Order #, item or amount"
          className="h-11 text-sm"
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
          className="h-11 flex-1 rounded-lg text-sm sm:w-auto sm:flex-none"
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
            className="h-11 flex-1 rounded-lg text-sm sm:w-auto sm:flex-none"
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
        className="h-11 shrink-0 text-sm"
      />
      <div className="w-full overflow-x-auto 2xl:w-auto">
        <SegmentedControl
          ariaLabel="Filter orders"
          size="md"
          optionClassName="h-11 text-sm"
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
