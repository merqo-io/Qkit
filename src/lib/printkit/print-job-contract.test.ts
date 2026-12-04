import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "@/test/fixtures/qkit-print-job.json";
import { createPrintJob } from "./client";

describe("printkit print-job request contract", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.PRINTKIT_KIT_SECRET = "s3cret";
    process.env.NEXT_PUBLIC_PRINTKIT_URL = "https://printkit.example";
  });
  afterEach(() => {
    process.env = { ...env };
    vi.restoreAllMocks();
  });

  it("sends exactly the fixture body with the qkit bearer header", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ id: "job-1" }), { status: 201 }),
      );
    global.fetch = fetchMock as unknown as typeof fetch;

    await createPrintJob({
      vendorId: fixture.vendor_id,
      orderId: fixture.source_ref,
      boothId: fixture.location_ref,
      customerName: fixture.payload.customer_name,
      orderNumber: fixture.payload.order_number,
      queuePosition: fixture.payload.queue_position,
      labels: fixture.labels,
    });

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.href).toBe("https://printkit.example/api/v1/print-jobs");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual(fixture);
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer qkit:s3cret",
    );
  });

  it("omits queue_position when none is given", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ id: "job-1" }), { status: 201 }),
      );
    global.fetch = fetchMock as unknown as typeof fetch;

    await createPrintJob({
      vendorId: fixture.vendor_id,
      orderId: fixture.source_ref,
      boothId: fixture.location_ref,
      customerName: "Ann",
      orderNumber: "007",
      labels: fixture.labels,
    });

    const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(JSON.parse(init.body as string).payload).toEqual({
      customer_name: "Ann",
      order_number: "007",
    });
  });
});
