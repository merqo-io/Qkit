import { describe, it, expect, vi, beforeEach } from "vitest";

const getUserMock = vi.fn();
const maybeSingleMock = vi.fn();
const selectMock = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: getUserMock },
      from: () => ({
        select: (columns: string) => {
          selectMock(columns);
          return { eq: () => ({ maybeSingle: maybeSingleMock }) };
        },
      }),
    }),
}));

const getPrinterStatusMock = vi.fn();
const printkitConfiguredMock = vi.fn();
const registerPrintLocationMock = vi.fn();
vi.mock("@/lib/printkit/client", () => ({
  registerPrintLocation: (...args: unknown[]) =>
    registerPrintLocationMock(...args),
  getPrinterStatus: (...args: unknown[]) => getPrinterStatusMock(...args),
  printkitConfigured: () => printkitConfiguredMock(),
}));

import { GET } from "./route";

const BOOTH = "11111111-1111-1111-8111-111111111111";

function request(booth: string | null = BOOTH): Request {
  const url = booth
    ? `https://qkit.test/api/printkit/printer-status?booth=${booth}`
    : "https://qkit.test/api/printkit/printer-status";
  return new Request(url);
}

const PRINTER = {
  display_name: "Feie FP-N20H",
  catalog_id: "feie-fp-n20h",
  connector: "vendor_cloud",
  state: "online" as const,
  last_seen_at: "2026-09-20T10:00:00.000Z",
  hardware_verified: false,
};

const MANAGE_URL = "https://printkit.test/dashboard/printers#booth-loc-1";

const ROW = {
  id: BOOTH,
  // Not the signed-in user: an admin reading a vendor's booth.
  vendor_id: "v2",
  name: "Kopitiam Cart",
  print_enabled: true,
};

beforeEach(() => {
  getUserMock.mockReset().mockResolvedValue({ data: { user: { id: "v1" } } });
  selectMock.mockReset();
  maybeSingleMock.mockReset().mockResolvedValue({ data: ROW });
  registerPrintLocationMock
    .mockReset()
    .mockResolvedValue({ ok: true, data: { id: "loc-1" } });
  printkitConfiguredMock.mockReset().mockReturnValue(true);
  getPrinterStatusMock.mockReset().mockResolvedValue({
    ok: true,
    data: { printer: PRINTER, manage_url: MANAGE_URL },
  });
});

describe("GET /api/printkit/printer-status", () => {
  it("rejects a signed-out caller", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });

    expect((await GET(request())).status).toBe(401);
    expect(getPrinterStatusMock).not.toHaveBeenCalled();
  });

  it("rejects a missing or malformed booth id", async () => {
    expect((await GET(request(null))).status).toBe(400);
    expect((await GET(request("not-a-uuid"))).status).toBe(400);
  });

  it("hides another vendor's booth behind a 404", async () => {
    maybeSingleMock.mockResolvedValue({ data: null });

    expect((await GET(request())).status).toBe(404);
    expect(getPrinterStatusMock).not.toHaveBeenCalled();
  });

  it("returns the printer printkit reports", async () => {
    const body = await (await GET(request())).json();

    expect(getPrinterStatusMock).toHaveBeenCalledWith(BOOTH);
    expect(body).toEqual({
      printer: PRINTER,
      manage_url: MANAGE_URL,
      reachable: true,
    });
  });

  it("reports printkit as unreachable rather than failing the page", async () => {
    getPrinterStatusMock.mockResolvedValue({
      ok: false,
      status: null,
      error: "Could not reach printkit",
    });

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      printer: null,
      reachable: false,
      configured: true,
      entitled: true,
    });
  });

  it("flags a 403 from printkit as not entitled", async () => {
    getPrinterStatusMock.mockResolvedValue({
      ok: false,
      status: 403,
      error: "Forbidden",
    });

    expect(await (await GET(request())).json()).toMatchObject({
      reachable: false,
      entitled: false,
    });
  });

  it("reports an unconfigured deployment as entitled and unreachable", async () => {
    printkitConfiguredMock.mockReturnValue(false);
    getPrinterStatusMock.mockResolvedValue({
      ok: false,
      status: null,
      error: "Printing is not configured yet.",
    });

    expect(await (await GET(request())).json()).toMatchObject({
      reachable: false,
      configured: false,
      entitled: true,
    });
  });

  it("says so when qkit itself has no printkit settings", async () => {
    printkitConfiguredMock.mockReturnValue(false);
    getPrinterStatusMock.mockResolvedValue({
      ok: false,
      status: null,
      error: "Printing is not configured yet.",
    });

    expect(await (await GET(request())).json()).toEqual({
      printer: null,
      reachable: false,
      configured: false,
      entitled: true,
    });
  });
});

describe("GET /api/printkit/printer-status self-heal", () => {
  const UNKNOWN = { printer: null, manage_url: null, registered: false };
  const KNOWN = { printer: PRINTER, manage_url: MANAGE_URL, registered: true };

  beforeEach(() => {
    getPrinterStatusMock
      .mockReset()
      .mockResolvedValueOnce({ ok: true, data: UNKNOWN })
      .mockResolvedValue({ ok: true, data: KNOWN });
  });

  it("registers a print-enabled booth and answers with the re-read status", async () => {
    const body = await (await GET(request())).json();

    expect(selectMock).toHaveBeenCalledWith(
      "id, vendor_id, name, print_enabled",
    );
    expect(registerPrintLocationMock).toHaveBeenCalledTimes(1);
    expect(registerPrintLocationMock).toHaveBeenCalledWith({
      vendorId: "v2",
      sourceRef: BOOTH,
      label: "Kopitiam Cart",
      active: true,
    });
    expect(getPrinterStatusMock).toHaveBeenCalledTimes(2);
    expect(body).toEqual({ ...KNOWN, reachable: true });
  });

  it("registers once even when the re-read still says unregistered", async () => {
    getPrinterStatusMock.mockReset().mockResolvedValue({
      ok: true,
      data: UNKNOWN,
    });

    await GET(request());

    expect(registerPrintLocationMock).toHaveBeenCalledTimes(1);
    expect(getPrinterStatusMock).toHaveBeenCalledTimes(2);
  });

  it("never registers a booth with printing off", async () => {
    maybeSingleMock.mockResolvedValue({
      data: { ...ROW, print_enabled: false },
    });

    expect(await (await GET(request())).json()).toEqual({
      ...UNKNOWN,
      reachable: true,
    });
    expect(registerPrintLocationMock).not.toHaveBeenCalled();
  });

  it.each([
    ["true", true],
    ["missing", undefined],
  ])("does not register when registered is %s", async (_, registered) => {
    getPrinterStatusMock.mockReset().mockResolvedValue({
      ok: true,
      data: { ...UNKNOWN, registered },
    });

    await GET(request());

    expect(registerPrintLocationMock).not.toHaveBeenCalled();
    expect(getPrinterStatusMock).toHaveBeenCalledTimes(1);
    expect(maybeSingleMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["deleted", { data: null }],
    ["set to printing off", { data: { ...ROW, print_enabled: false } }],
    ["unreadable", { data: ROW, error: { message: "boom" } }],
  ])(
    "does not register a booth %s during the status call",
    async (_, fresh) => {
      maybeSingleMock
        .mockReset()
        .mockResolvedValueOnce({ data: ROW })
        .mockResolvedValue(fresh);

      const response = await GET(request());

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ...UNKNOWN, reachable: true });
      expect(registerPrintLocationMock).not.toHaveBeenCalled();
      expect(getPrinterStatusMock).toHaveBeenCalledTimes(1);
    },
  );

  it("registers the name the booth has after the status call", async () => {
    maybeSingleMock
      .mockReset()
      .mockResolvedValueOnce({ data: ROW })
      .mockResolvedValue({ data: { ...ROW, name: "Teh Cart" } });

    await GET(request());

    expect(registerPrintLocationMock).toHaveBeenCalledWith(
      expect.objectContaining({ label: "Teh Cart" }),
    );
  });

  it.each([
    [
      "returns ok:false",
      () =>
        registerPrintLocationMock.mockResolvedValue({
          ok: false,
          status: 500,
          error: "boom",
        }),
      [500, "boom"],
    ],
    [
      "rejects",
      () => registerPrintLocationMock.mockRejectedValue("down"),
      ["down"],
    ],
  ])(
    "keeps the first status and logs when registration %s",
    async (_, arrange, logArgs) => {
      arrange();
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});

      const response = await GET(request());

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ...UNKNOWN, reachable: true });
      expect(getPrinterStatusMock).toHaveBeenCalledTimes(1);
      expect(logged).toHaveBeenCalledWith(
        "printer-status: registerPrintLocation failed",
        ...logArgs,
      );
      logged.mockRestore();
    },
  );

  it("keeps the first status when the re-read fails", async () => {
    getPrinterStatusMock
      .mockReset()
      .mockResolvedValueOnce({ ok: true, data: UNKNOWN })
      .mockResolvedValue({ ok: false, status: null, error: "timeout" });

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...UNKNOWN, reachable: true });
  });
});
