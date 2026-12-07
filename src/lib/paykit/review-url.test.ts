import { describe, expect, it } from "vitest";
import { paykitConfirmUrl, paykitCounterUrl } from "./review-url";

const BASE = "https://paykit.example";

describe("paykitConfirmUrl", () => {
  it("finds the order by kit and order_ref and carries return_to", () => {
    const url = new URL(
      paykitConfirmUrl("o-1", "https://qkit.merqo.io/dashboard", BASE),
    );
    expect(url.pathname).toBe("/dashboard/confirm");
    expect(url.searchParams.get("kit")).toBe("qkit");
    expect(url.searchParams.get("order_ref")).toBe("o-1");
    expect(url.searchParams.get("return_to")).toBe(
      "https://qkit.merqo.io/dashboard",
    );
  });

  it("omits return_to when there is none", () => {
    expect(paykitConfirmUrl("o-1", null, BASE)).not.toContain("return_to");
  });
});

describe("paykitCounterUrl", () => {
  it("points at the counter page for the transaction", () => {
    const url = new URL(paykitCounterUrl("tx-1", "https://x.merqo.io/", BASE));
    expect(url.pathname).toBe("/dashboard/counter/tx-1");
    expect(url.searchParams.get("return_to")).toBe("https://x.merqo.io/");
  });
});
