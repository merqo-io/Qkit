import { beforeEach, describe, expect, it, vi } from "vitest";

const { entitlement, load } = vi.hoisted(() => ({
  entitlement: vi.fn(),
  load: vi.fn(),
}));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  loadEntitlement: entitlement,
}));
vi.mock("../statement-data", () => ({ loadStatement: load }));
import { GET } from "./route";

const req = (qs = "") =>
  new Request(`http://x/dashboard/completed/statement${qs}`);

beforeEach(() => {
  vi.clearAllMocks();
  entitlement.mockResolvedValue({ user: { id: "u" }, vendor: { id: "u" } });
});

describe("GET /dashboard/completed/statement", () => {
  it("answers 401 without a session instead of redirecting", async () => {
    entitlement.mockResolvedValue({ user: null, vendor: null });
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(load).not.toHaveBeenCalled();
  });

  it("answers 401 when a later gate redirects", async () => {
    load.mockRejectedValue(
      Object.assign(new Error("redirect"), { digest: "NEXT_REDIRECT;x" }),
    );
    expect((await GET(req())).status).toBe(401);
  });

  it("returns the CSV for the parsed filters", async () => {
    load.mockResolvedValue({
      failed: false,
      booths: [],
      rows: [],
      numberOf: () => null,
    });
    const res = await GET(req("?kind=paynow"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(load.mock.calls[0][0].kind).toBe("paynow");
    expect((await res.text()).split("\n")[0]).toContain("Order,Date");
  });

  it("answers 500 when the read failed", async () => {
    load.mockResolvedValue({ failed: true, rows: [], numberOf: () => null });
    expect((await GET(req())).status).toBe(500);
  });
});
