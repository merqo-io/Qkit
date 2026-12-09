// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SiteFooter } from "./site-footer";

describe("SiteFooter", () => {
  it("renders the wordmark, tagline, copyright line, and sign-in link", () => {
    render(<SiteFooter showSignIn />);

    expect(
      screen.getByRole("link", { name: "QKit home, back to top" }),
    ).toHaveAttribute("href", "/#top");
    expect(screen.getByText("a merqo kit")).toBeInTheDocument();
    expect(screen.getByText("© 2026 merqo")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Vendor sign in →" }),
    ).toHaveAttribute("href", "/login");
  });

  it("leaves the sign-in link off by default, for the signed-in dashboard", () => {
    render(<SiteFooter />);
    expect(
      screen.queryByRole("link", { name: "Vendor sign in →" }),
    ).not.toBeInTheDocument();
  });

  it("links to the About page", () => {
    render(<SiteFooter />);
    expect(screen.getByRole("link", { name: "About" })).toHaveAttribute(
      "href",
      "/about",
    );
  });

  it("links to the public FAQ page", () => {
    render(<SiteFooter />);
    expect(screen.getByRole("link", { name: "FAQ" })).toHaveAttribute(
      "href",
      "/faq",
    );
  });

  it("links to the Terms and Privacy pages", () => {
    render(<SiteFooter />);
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute(
      "href",
      "/legal/terms",
    );
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute(
      "href",
      "/legal/privacy",
    );
  });

  it("accepts reserveBackToTop and still renders the footer links", () => {
    render(<SiteFooter reserveBackToTop />);
    expect(screen.getByRole("link", { name: "FAQ" })).toBeInTheDocument();
  });
});

describe("SiteFooter reserveBackToTop", () => {
  it("reserves no BackToTop space by default", () => {
    const { container } = render(<SiteFooter />);
    expect(container.innerHTML).not.toContain("sm:pr-20");
  });

  it("reserves the BackToTop column when asked", () => {
    const { container } = render(<SiteFooter reserveBackToTop />);
    expect(container.innerHTML).toContain("sm:pr-20");
  });
});
