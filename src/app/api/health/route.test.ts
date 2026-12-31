import { expect, it } from "vitest";
import { GET } from "./route";

it("answers 200 with a status and timestamp only", async () => {
  const response = await GET(new Request("https://test.invalid/api/health"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    status: "ok",
    timestamp: expect.any(String),
  });
});
