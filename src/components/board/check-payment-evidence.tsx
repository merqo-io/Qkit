"use client";

import { useState } from "react";
import Image from "next/image";
import { Check } from "lucide-react";
import { Button } from "@merqo/ui/primitives";

import { BUTTON_CLASS, type Review } from "./check-payment-types";

// Unoptimized: a signed, short-lived address must not be cached or proxied.
function Screenshot({
  url,
  compact,
  onReload,
}: {
  url: string;
  compact: boolean;
  onReload: () => void;
}) {
  const [large, setLarge] = useState(false);
  const [failed, setFailed] = useState(false);

  const height = compact ? "max-h-[24dvh]" : "max-h-[32dvh]";

  if (failed)
    return (
      <div className="grid gap-2 rounded-lg border border-border p-3">
        <p className="text-sm">
          The screenshot did not load. The link may have expired.
        </p>
        <Button
          type="button"
          variant="outline"
          className={BUTTON_CLASS}
          onClick={onReload}
        >
          Reload
        </Button>
      </div>
    );

  return (
    <button
      type="button"
      onClick={() => setLarge((value) => !value)}
      aria-expanded={large}
      aria-label={large ? "Shrink screenshot" : "Enlarge screenshot"}
      className={`relative block w-full rounded-lg border border-border bg-muted ${large ? "cursor-zoom-out" : "cursor-zoom-in"}`}
    >
      <Image
        src={url}
        alt="Customer's payment screenshot"
        unoptimized
        width={600}
        height={900}
        loading="eager"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={
          large
            ? "h-auto w-full rounded-lg"
            : `mx-auto h-auto w-auto max-w-full object-contain ${height}`
        }
      />
      {!large && (
        <span
          aria-hidden="true"
          className="absolute right-2 bottom-2 rounded-full bg-foreground/80 px-3 py-1 text-xs font-medium text-background"
        >
          Tap to enlarge
        </span>
      )}
    </button>
  );
}

export function Evidence({
  review,
  onReload,
}: {
  review: Review;
  onReload: () => void;
}) {
  return (
    <>
      {review.proofUrl ? (
        <Screenshot
          key={review.proofUrl}
          url={review.proofUrl}
          compact={review.warning !== null}
          onReload={onReload}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          There is no screenshot for this payment.
        </p>
      )}
      {review.amountMatch === true && (
        <p className="flex items-center gap-1.5 font-semibold text-success">
          <Check className="size-5 shrink-0" aria-hidden="true" />
          Amount found in the screenshot
        </p>
      )}
    </>
  );
}
