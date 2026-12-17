"use client";

import { useState } from "react";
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
import {
  SEARCH_MAX_LENGTH,
  STATEMENT_CHIPS,
  chipOf,
  chipOverrides,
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
  const [q, setQ] = useState(filters.q ?? "");
  const customDates = Boolean(
    filters.fromDate || filters.toDate || filters.sinceIso || filters.untilIso,
  );
  const activeChip = chipOf(filters);

  function go(overrides: Partial<HistoryFilters>) {
    router.push(hrefFor(filters, overrides));
  }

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
    <div className="mb-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <form
          role="search"
          className="min-w-56 flex-1 sm:max-w-sm"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q: q.trim() || undefined });
          }}
        >
          <SearchField
            aria-label="Search orders"
            placeholder="Order #, item or amount"
            maxLength={SEARCH_MAX_LENGTH}
            value={q}
            onValueChange={(next) => {
              setQ(next);
              if (next === "" && filters.q) go({ q: undefined });
            }}
          />
        </form>
        <Select
          value={customDates ? "custom" : filters.range}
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
            className="min-h-11 rounded-lg text-sm"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {customDates && (
              <SelectItem value="custom" disabled>
                Custom dates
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
            value={filters.boothId ?? ALL_BOOTHS}
            onValueChange={(id) =>
              go({ boothId: id === ALL_BOOTHS ? undefined : id })
            }
          >
            <SelectTrigger
              aria-label="Filter by booth"
              className="min-h-11 rounded-lg text-sm"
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
      </div>
      <div className="overflow-x-auto">
        <SegmentedControl
          ariaLabel="Filter orders"
          size="sm"
          optionClassName="[@media(pointer:coarse)]:min-h-11"
          options={STATEMENT_CHIPS.map((chip) => ({
            label: chip.label,
            href: hrefFor(filters, chipOverrides(chip.id)),
            selected: chip.id === activeChip,
          }))}
        />
      </div>
      <div>
        <DownloadButton
          label="Download statement"
          pendingLabel="Preparing"
          onDownload={downloadStatement}
          onError={() => toast.error("Couldn't download the statement.")}
          className="min-h-11"
        />
      </div>
    </div>
  );
}
