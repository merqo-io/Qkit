import type { PaymentCheckView } from "@/app/dashboard/payment-check-actions";

export type Review = Extract<PaymentCheckView, { state: "review" }>;

export type CheckState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "refund"; message: string }
  | { kind: "review"; review: Review }
  | {
      kind: "accepted";
      started: boolean;
      cents: number;
      note?: string;
    };

export const BUTTON_CLASS =
  "h-auto min-h-12 w-full rounded-lg py-2 text-base font-medium whitespace-normal";
