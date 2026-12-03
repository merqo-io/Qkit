"use client";

import { DownloadButton, downloadCsv } from "@merqo/ui";
import { salesSummaryToCsv, toSalesSummaryV1 } from "@/lib/sales-summary";
import type { StatsSummary } from "@/lib/stats";

export function ExportButton({
  summary,
  range,
  boothId,
}: {
  summary: StatsSummary;
  range: string;
  boothId: string;
}) {
  function download() {
    const v1 = toSalesSummaryV1(summary, {
      range,
      boothId,
      generatedAt: new Date().toISOString(),
    });
    downloadCsv(
      `qkit-sales-${range}.csv`,
      salesSummaryToCsv(v1, {
        items: summary.topItems,
        totals: summary.itemTotals,
      }),
    );
  }

  return (
    <DownloadButton
      label="Export CSV"
      onDownload={download}
      className="rounded-lg text-muted-foreground hover:text-foreground"
    />
  );
}
