import type { PaymentCheckView } from "@/app/dashboard/payment-check-actions";

export type Review = Extract<PaymentCheckView, { state: "review" }>;

export type CheckState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  // Decided, with something the vendor still has to do: nothing to retry.
  | { kind: "refund"; message: string }
  | { kind: "review"; review: Review }
  // Accepted, with more payments waiting to be checked.
  | { kind: "accepted"; started: boolean; cents: number };

export const BUTTON_CLASS =
  "h-auto min-h-12 w-full rounded-lg py-2 text-base font-medium whitespace-normal";
