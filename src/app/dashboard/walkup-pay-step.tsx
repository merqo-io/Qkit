"use client";

import { Money } from "@merqo/ui";
import { ExternalLink } from "lucide-react";
import { Button } from "@merqo/ui/primitives";

import { EYEBROW_CLASS } from "@/lib/utils";
import { paykitCounterUrl } from "@/lib/paykit/review-url";
import { useReturnTo } from "@/lib/paykit/use-return-to";

interface Props {
  amountCents: number;
  // paykit's transaction for the order, or null when paykit could not be
  // reached. Without it the order stays on the board for the vendor to review
  // in paykit later.
  transactionId: string | null;
  onDone: () => void;
}

/**
 * Second step of a walk-up order at a booth that takes payment: the order is
 * already on the board, unpaid. Taking the payment happens in paykit's counter
 * view; qkit only hands off to it and learns the result from paykit's
 * callback.
 */
export function WalkupPayStep({ amountCents, transactionId, onDone }: Props) {
  const returnTo = useReturnTo();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex min-h-full flex-col items-center justify-center gap-3 p-5">
          <p className={EYEBROW_CLASS}>Amount to pay</p>
          <p className="font-mono text-5xl font-bold">
            <Money cents={amountCents} />
          </p>
          {transactionId ? (
            <Button asChild size="lg" className="h-12 rounded-xl font-semibold">
              <a
                href={paykitCounterUrl(transactionId, returnTo)}
                target="_blank"
                rel="noreferrer"
              >
                Open payment screen
                <ExternalLink className="size-4" aria-hidden="true" />
              </a>
            </Button>
          ) : (
            <p className="max-w-xs text-center text-sm text-muted-foreground">
              The payment screen could not load. Review the payment from the
              ticket on the board.
            </p>
          )}
          <p className="max-w-xs text-center text-sm text-muted-foreground">
            Confirm the payment in paykit. The ticket updates here once you do.
          </p>
        </div>
      </div>

      <div className="shrink-0 border-t border-border p-4">
        <Button
          type="button"
          size="lg"
          variant="outline"
          className="h-12 w-full rounded-xl font-semibold"
          onClick={onDone}
        >
          Done
        </Button>
      </div>
    </div>
  );
}
