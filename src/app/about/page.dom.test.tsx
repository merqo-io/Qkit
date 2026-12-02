// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AboutPage, { generateMetadata } from "./page";

const { getUser } = vi.hoisted(() => ({ getUser: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () => Promise.resolve({ auth: { getUser } }),
}));

describe("AboutPage metadata", () => {
  it("sets its own share title and description and keeps the root image", async () => {
    const images = [{ url: "https://qkit.merqo.io/opengraph-image.png" }];
    const meta = await generateMetadata(
      {},
      Promise.resolve({ openGraph: { images }, twitter: { images } }) as never,
    );
    expect(meta.openGraph).toMatchObject({
      title: "About | QKit",
      description: expect.stringContaining("booth ordering tool"),
      siteName: "QKit",
      images,
    });
    expect(meta.twitter).toMatchObject({ title: "About | QKit", images });
  });
});

describe("AboutPage", () => {
  it("renders the merqo origin story and a link back to how QKit works", async () => {
    getUser.mockResolvedValue({ data: { user: null } });

    render(await AboutPage());

    expect(screen.getByText("Why merqo")).toBeInTheDocument();
    expect(
      screen.getByText(/wedding, in the queue for a coffee cart/),
    ).toBeInTheDocument();
    expect(screen.getByText(/reading this on QKit/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "See how QKit works" }),
    ).toHaveAttribute("href", "/#how");
  });

  it("shows the Dashboard nav link for a signed-in vendor", async () => {
    getUser.mockResolvedValue({
      data: { user: { id: "u1", email: "vendor@example.com" } },
    });

    render(await AboutPage());

    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });
});
