import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => vi.restoreAllMocks());

describe("GET /api/health", () => {
  it("answers 200 with a status and timestamp only", async () => {
    vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const response = await GET(new Request("https://test.invalid/api/health"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { timestamp: string };
    expect(body).toEqual({ status: "ok", timestamp: expect.any(String) });
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });
});
