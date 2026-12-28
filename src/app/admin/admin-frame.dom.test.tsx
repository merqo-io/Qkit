// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { pathname } = vi.hoisted(() => ({ pathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: pathname }));
import { AdminFrame } from "./admin-frame";

const frame = () => (
  <AdminFrame wordmark="QKit" actions={null}>
    content
  </AdminFrame>
);

describe("AdminFrame", () => {
  it("lists every section in the standard order", () => {
    pathname.mockReturnValue("/admin");
    render(frame());
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Overview",
      "Vendors",
      "Orders",
      "Events",
      "Feedback",
      "Schema",
      "Activity",
    ]);
  });

  it("marks only the current tab and sizes links as touch targets", () => {
    pathname.mockReturnValue("/admin/vendors/abc");
    render(frame());
    expect(screen.getByRole("link", { name: "Vendors" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Overview" })).not.toHaveAttribute(
      "aria-current",
    );
    expect(screen.getByRole("link", { name: "Activity" })).toHaveClass(
      "min-h-11",
    );
  });
});
