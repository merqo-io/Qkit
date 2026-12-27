"use client";

import Link from "next/link";
import type { ArrivalConfirmMethod } from "@/lib/types";

const OPTIONS: { value: ArrivalConfirmMethod; label: string }[] = [
  { value: "tap", label: "Tap on their phone" },
  { value: "qr_scan", label: "Scan a QR code at the counter" },
];

/** How customers say they have arrived, for a booth that holds prep. */
export function ArrivalMethodPicker({
  method,
  onChange,
  boothId,
  posterReady,
}: {
  method: ArrivalConfirmMethod;
  onChange: (method: ArrivalConfirmMethod) => void;
  // Absent while the booth is being created: it has no QR page yet.
  boothId: string | undefined;
  // The counter scan is saved, so leaving for the QR page loses nothing of it.
  posterReady: boolean;
}) {
  return (
    <fieldset className="rounded-xl border border-border bg-card px-4 py-2.5">
      <legend className="sr-only">How customers confirm arrival</legend>
      <p aria-hidden="true" className="text-sm font-medium">
        How customers confirm arrival
      </p>
      {OPTIONS.map((option) => (
        <label
          key={option.value}
          className="flex min-h-11 items-center gap-3 text-sm"
        >
          <input
            type="radio"
            name="arrival-confirm-method"
            value={option.value}
            checked={method === option.value}
            onChange={() => onChange(option.value)}
            className="size-4 shrink-0 accent-primary"
          />
          {option.label}
        </label>
      ))}
      {method === "qr_scan" ? (
        <p className="pb-1 text-sm text-muted-foreground">
          Print the arrival poster and put it on your counter.{" "}
          {boothId && posterReady ? (
            <Link
              href={`/dashboard/booths/${boothId}/qr`}
              className="font-medium text-primary underline"
            >
              Get it from the QR page
            </Link>
          ) : (
            "Save first, then get it from the booth's QR page."
          )}
        </p>
      ) : null}
    </fieldset>
  );
}
