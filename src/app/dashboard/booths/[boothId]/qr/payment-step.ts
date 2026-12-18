import type { PaymentSetup } from "@/lib/paykit/payment-setup";
import type { PaymentStep } from "./go-live-card";

/**
 * A booth that does not take payment needs nothing from paykit, so it is done
 * whatever paykit holds; when paykit has usable details the step also offers a
 * turn-on. Otherwise it ticks only when details are on file in paykit.
 */
export function paymentStepOf(
  state: PaymentSetup["state"],
  takesPayment: boolean,
): PaymentStep {
  if (!takesPayment) {
    return state === "none" || state === "unreachable" ? "notNeeded" : "off";
  }
  if (state === "unreachable") return "unknown";
  if (state === "none") return "missing";
  return "ready";
}
