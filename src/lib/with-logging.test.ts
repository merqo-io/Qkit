import { afterEach, describe, expect, it, vi } from "vitest";
import { withLogging } from "./with-logging";

afterEach(() => vi.restoreAllMocks());

const request = () =>
  new Request("https://test.invalid/api/thing?token=private", {
    method: "POST",
    headers: { authorization: "Bearer private" },
    body: "private",
  });

function logged(write: { mock: { calls: unknown[][] } }) {
  return JSON.parse(String(write.mock.calls[0][0])) as Record<string, unknown>;
}

describe("withLogging", () => {
  it("passes the response and context through and logs no secrets", async () => {
    const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const response = new Response(null, { status: 201 });
    const handler = vi.fn().mockResolvedValue(response);
    const context = { params: Promise.resolve({ id: "item" }) };
    const input = request();
    expect(await withLogging(handler)(input, context)).toBe(response);
    expect(handler).toHaveBeenCalledWith(input, context);
    expect(logged(write)).toEqual({
      requestId: expect.any(String),
      method: "POST",
      path: "/api/thing",
      status: 201,
      durationMs: expect.any(Number),
    });
  });

  it("logs a 500 and rethrows without logging the error text", async () => {
    const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const failing = withLogging(async () => {
      throw new Error("private");
    });
    await expect(failing(request())).rejects.toThrow("private");
    expect(logged(write)).toMatchObject({ status: 500 });
    expect(String(write.mock.calls[0][0])).not.toContain("private");
  });
});
