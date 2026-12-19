import type { ReactNode } from "react";
import Link from "next/link";
import { Check, Circle } from "lucide-react";
import { Button } from "@merqo/ui/primitives";

import { orderPath } from "@/lib/booth/code";
import { EYEBROW_CLASS } from "@/lib/utils";
import { OpenBoothButton } from "./open-booth-button";
import { TestOrderButton } from "./test-order-button";
import { TurnOnPaymentButton } from "./turn-on-payment-button";

/**
 * `notNeeded` means this booth's Take payment switch is off and paykit holds
 * nothing, so orders are free. `off` is the same but details are on file, so
 * a one-tap turn-on is offered.
 * `unknown` means paykit did not answer, so the step shows no tick either way.
 * `checking` is the placeholder shown while paykit is still being asked.
 */
export type PaymentStep =
  | "ready"
  | "notNeeded"
  | "off"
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
  Exclude<PaymentStep, "checking" | "notNeeded" | "off">,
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
  boothId,
  payment,
  paymentUrl,
}: {
  boothId: string;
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
  } else if (payment === "off") {
    action = <TurnOnPaymentButton boothId={boothId} />;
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
        payment !== "unknown" && <Tick done={payment !== "missing"} />
      )}
      <span className="flex-1">
        {payment === "notNeeded" || payment === "off"
          ? "Payment not needed"
          : "Payment set up"}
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
          {!takesPayment && isActive && menuReady && !hasOrder && (
            <TestOrderButton boothId={boothId} />
          )}
          <Button
            asChild
            size="lg"
            variant={takesPayment ? "default" : "outline"}
            className="h-12 w-full rounded-xl"
          >
            <a href={orderPath(code)} target="_blank" rel="noopener noreferrer">
              Open my booth page
            </a>
          </Button>
          <p className="text-sm text-muted-foreground">
            {takesPayment
              ? "Order from your phone to see how it looks. This booth takes payment, so a real payment is needed to finish the order. "
              : "The test order is free, marked TEST on your board, and takes no payment. Cancel it once you have seen it. "}
            <Link href="/dashboard" className={LINK_CLASS}>
              Go to board
            </Link>
          </p>
        </li>
      </ul>
    </section>
  );
}
