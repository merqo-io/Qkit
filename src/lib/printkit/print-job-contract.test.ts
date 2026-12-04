import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "@/test/fixtures/qkit-print-job.json";
import { createPrintJob } from "./client";

function mockFetch() {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ id: "job-1" }), { status: 201 }),
    );
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

describe("printkit print-job request contract", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.PRINTKIT_KIT_SECRET = "test-secret";
    process.env.NEXT_PUBLIC_PRINTKIT_URL = "https://printkit.example";
  });
  afterEach(() => {
    process.env = { ...env };
    vi.restoreAllMocks();
  });

  it("sends exactly the fixture body with the qkit bearer header", async () => {
    const fetchMock = mockFetch();
    const { body } = fixture;

    await createPrintJob({
      vendorId: body.vendor_id,
      orderId: body.source_ref,
      boothId: body.location_ref,
      customerName: body.payload.customer_name,
      orderNumber: body.payload.order_number,
      queuePosition: body.payload.queue_position,
      labels: body.labels,
    });

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(url.href).toBe("https://printkit.example/api/v1/print-jobs");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual(body);
    expect(headers.Authorization).toBe(fixture.headers.authorization);
    expect(headers["Content-Type"]).toBe(fixture.headers["content-type"]);
  });

  it("omits queue_position when none is given", async () => {
    const fetchMock = mockFetch();
    const { body } = fixture;

    await createPrintJob({
      vendorId: body.vendor_id,
      orderId: body.source_ref,
      boothId: body.location_ref,
      customerName: "Ann",
      orderNumber: "007",
      labels: body.labels,
    });

    const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(JSON.parse(init.body as string).payload).toEqual({
      customer_name: "Ann",
      order_number: "007",
    });
  });
});
