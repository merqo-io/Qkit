import { describe, expect, it } from "vitest";
import { insightsHref, parseInsightsView } from "./redirect-target";

describe("insightsHref", () => {
  it("maps the old Stats and History routes onto their Insights view", () => {
    expect(insightsHref("overview", { x: "y" })).toBe(
      "/dashboard/insights?view=overview&x=y",
    );
    expect(insightsHref("orders", { x: "y", status: "ready" })).toBe(
      "/dashboard/insights?view=orders&x=y&status=ready",
    );
  });
  it("keeps repeated params and ignores a caller-supplied view", () => {
    expect(insightsHref("orders", { a: ["1", "2"], view: "overview" })).toBe(
      "/dashboard/insights?view=orders&a=1&a=2",
    );
  });
  it("works with no params", () => {
    expect(insightsHref("overview")).toBe("/dashboard/insights?view=overview");
  });
});

describe("parseInsightsView", () => {
  it("defaults to overview and only accepts orders explicitly", () => {
    expect(parseInsightsView(undefined)).toBe("overview");
    expect(parseInsightsView("nope")).toBe("overview");
    expect(parseInsightsView("orders")).toBe("orders");
    expect(parseInsightsView(["orders", "overview"])).toBe("orders");
  });
});
