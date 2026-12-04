// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { goToPay } from "./go-to-pay";

describe("goToPay", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("makes one hard navigation to the pay step", () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign, origin: "https://q.test" });
    goToPay("b", "tok");
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(
      new URL("https://q.test/order/b/pay?t=tok"),
    );
  });
});
