import type { PaymentSetup } from "@/lib/paykit/payment-setup";
import type { PaymentStep } from "./go-live-card";

/**
 * The step ticks only when orders at this booth will really ask for payment:
 * details on file in paykit and the booth's own switch on.
 */
export function paymentStepOf(
  state: PaymentSetup["state"],
  takesPayment: boolean,
): PaymentStep {
  if (state === "unreachable") return "unknown";
  if (state === "none") return "missing";
  return takesPayment ? "ready" : "off";
}
