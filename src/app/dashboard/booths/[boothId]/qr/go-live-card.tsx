import type { ReactNode } from "react";
import Link from "next/link";
import { Check, Circle } from "lucide-react";
import { Button } from "@merqo/ui/primitives";

import { orderPath } from "@/lib/booth/code";
import { EYEBROW_CLASS } from "@/lib/utils";
import { OpenBoothButton } from "./open-booth-button";

/**
 * `notNeeded` means this booth's Take payment switch is off, so orders are free.
 * `unknown` means paykit did not answer, so the step shows no tick either way.
 * `checking` is the placeholder shown while paykit is still being asked.
 */
export type PaymentStep =
  | "ready"
  | "notNeeded"
  | "missing"
  | "unknown"
  | "checking";

interface Props {
  boothId: string;
  code: string;
  menuReady: boolean;
  isActive: boolean;
  hasOrder?: boolean;
  takesPayment?: boolean;
  paymentRow: ReactNode;
}

const LINK_CLASS =
  "inline-flex min-h-11 items-center font-medium text-primary hover:underline";

function Tick({ done }: { done: boolean }) {
  return done ? (
    <Check className="size-5 shrink-0 text-primary" aria-label="Done" />
  ) : (
    <Circle
      className="size-5 shrink-0 text-muted-foreground"
      aria-label="Not done"
    />
  );
}

const PAYMENT_LINK_TEXT: Record<
  Exclude<PaymentStep, "checking" | "notNeeded">,
  string
> = {
  ready: "Change payment",
  missing: "Set up payment",
  unknown: "Check payment in PayKit",
};

/**
 * The link opens in this tab: paykit's way back lands on the tab that sent
 * the vendor, and a second tab on a phone strands them in paykit.
 */
export function PaymentRow({
  payment,
  paymentUrl,
}: {
  payment: PaymentStep;
  paymentUrl: string;
}) {
  let action: ReactNode;
  if (payment === "checking") {
    action = (
      <span className="inline-flex min-h-11 items-center text-muted-foreground">
        Checking payment...
      </span>
    );
  } else if (payment === "notNeeded") {
    action = null;
  } else {
    action = (
      <a href={paymentUrl} className={LINK_CLASS}>
        {PAYMENT_LINK_TEXT[payment]}
      </a>
    );
  }

  return (
    <li className="flex items-center gap-3 py-1">
      {payment === "checking" ? (
        <Circle
          className="size-5 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      ) : (
        payment !== "unknown" && (
          <Tick done={payment === "ready" || payment === "notNeeded"} />
        )
      )}
      <span className="flex-1">
        {payment === "notNeeded" ? "Payment not needed" : "Payment set up"}
      </span>
      {action}
    </li>
  );
}

export function GoLiveCard({
  boothId,
  code,
  menuReady,
  isActive,
  hasOrder = false,
  takesPayment = false,
  paymentRow,
}: Props) {
  return (
    <section
      aria-label="Go live"
      className="space-y-1 rounded-2xl border border-border bg-card px-5 py-4"
    >
      <p className={EYEBROW_CLASS}>Go live</p>
      <ul className="divide-y divide-border">
        <li className="flex items-center gap-3 py-1">
          <Tick done={menuReady} />
          <span className="flex-1">Menu ready</span>
          <Link
            href={`/dashboard/booths/${boothId}/menu`}
            className={LINK_CLASS}
          >
            {menuReady ? "Edit menu" : "Add items"}
          </Link>
        </li>
        {paymentRow}
        <li className="flex items-center gap-3 py-1">
          <Tick done={isActive} />
          <span className="flex-1">Open for orders</span>
          {!isActive && <OpenBoothButton boothId={boothId} />}
        </li>
        <li className="space-y-2 py-3">
          <div className="flex items-center gap-3">
            <Tick done={hasOrder} />
            <span className="flex-1">Place a test order</span>
          </div>
          <Button asChild size="lg" className="h-12 w-full rounded-xl">
            <a href={orderPath(code)} target="_blank" rel="noopener noreferrer">
              Open my booth page
            </a>
          </Button>
          <p className="text-sm text-muted-foreground">
            {takesPayment
              ? "Order from your phone to see how it looks. This booth takes payment, so a real payment is needed to finish the order. "
              : "Order any item from your phone. It is free, so no payment is asked. Then watch it land on your board. "}
            <Link href="/dashboard" className={LINK_CLASS}>
              Go to board
            </Link>
          </p>
        </li>
      </ul>
    </section>
  );
}
