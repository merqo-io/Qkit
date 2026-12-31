import { expect, it, vi } from "vitest";
import { withLogging } from "./with-logging";

const url = "https://test.invalid/api/thing?token=private";

it("logs the status without query strings or error text", async () => {
  const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
  const response = new Response(null, { status: 201 });
  await expect(
    withLogging(async () => response)(new Request(url)),
  ).resolves.toBe(response);
  const failing = withLogging(async () => {
    throw new Error("private");
  });
  await expect(failing(new Request(url))).rejects.toThrow("private");
  const lines = write.mock.calls.map(([line]) => String(line));
  expect(lines.join("")).not.toContain("private");
  expect(lines.map((line) => JSON.parse(line))).toMatchObject([
    { method: "GET", path: "/api/thing", status: 201 },
    { status: 500 },
  ]);
  write.mockRestore();
});
