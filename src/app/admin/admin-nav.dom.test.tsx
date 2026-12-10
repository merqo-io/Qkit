// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { pathname } = vi.hoisted(() => ({ pathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: pathname }));
import { AdminNav } from "./admin-nav";

describe("AdminNav", () => {
  it("marks only the current tab and sizes links as touch targets", () => {
    pathname.mockReturnValue("/admin/vendors/abc");
    render(<AdminNav />);
    expect(screen.getByRole("link", { name: "Vendors" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Overview" })).not.toHaveAttribute(
      "aria-current",
    );
    expect(screen.getByRole("link", { name: "Feedback" })).toHaveClass(
      "min-h-11",
    );
  });

  it("links the order inspector and ops events tabs", () => {
    pathname.mockReturnValue("/admin/orders/abc");
    render(<AdminNav />);
    expect(screen.getByRole("link", { name: "Orders" })).toHaveAttribute(
      "href",
      "/admin/orders",
    );
    expect(screen.getByRole("link", { name: "Orders" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Events" })).toHaveAttribute(
      "href",
      "/admin/events",
    );
  });
});
