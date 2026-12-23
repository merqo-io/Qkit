import { afterEach, expect, it, vi } from "vitest";
import type { ServiceClient } from "@/lib/ops-events";
import { alertIfPaidOrderCancelled } from "./cancelled-payment-alert";

const { recordOpsEventMock } = vi.hoisted(() => ({
  recordOpsEventMock: vi.fn(),
}));
vi.mock("@/lib/ops-events", () => ({ recordOpsEvent: recordOpsEventMock }));
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: () => Promise.resolve(true),
}));

const order = {
  status: "cancelled",
  booth_id: "b1",
  order_number: null,
  total_cents: 800,
  created_at: "2026-08-11T00:00:00Z",
  is_test: false,
};
const supabase = {
  from: (table: string) => {
    const node = {
      select: () => node,
      eq: () => node,
      limit: () => Promise.resolve({ data: [] }),
      maybeSingle: () =>
        Promise.resolve({ data: table === "orders" ? order : null }),
    };
    return node;
  },
} as unknown as ServiceClient;

afterEach(() => vi.restoreAllMocks());

// The real notifyVendor: merqo answers 200 when it has nowhere to send.
it("records an unsent alert when merqo says it sent nothing", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ ok: true, sent: false }), { status: 200 }),
  );
  await alertIfPaidOrderCancelled(supabase, "o1", "v1");
  expect(recordOpsEventMock).toHaveBeenCalledWith(supabase, {
    vendorId: "v1",
    kind: "action_error",
    ref: "o1",
    code: "paid_after_cancel_unsent",
  });
});
