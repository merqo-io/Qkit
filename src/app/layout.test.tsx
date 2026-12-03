import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("next/font/google", () => ({
  Fraunces: () => ({ variable: "fraunces" }),
  Hanken_Grotesk: () => ({ variable: "hanken" }),
  Space_Mono: () => ({ variable: "space" }),
}));
const { headersMock } = vi.hoisted(() => ({ headersMock: vi.fn() }));
vi.mock("next/headers", () => ({ headers: headersMock }));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: createClient }));
import RootLayout, { metadata } from "./layout";
import { forgetPlatformSettings } from "@/lib/platform-settings";

beforeEach(() => {
  forgetPlatformSettings();
  headersMock.mockResolvedValue(new Headers());
});

describe("root layout nonce", () => {
  it("hands the proxy nonce to the theme script", async () => {
    headersMock.mockResolvedValue(new Headers({ "x-nonce": "abc123" }));
    createClient.mockRejectedValueOnce(new Error("Offline"));
    const root = await RootLayout({ children: "Content" });
    expect(root.props.children.props.children[2].props.nonce).toBe("abc123");
  });
});

describe("optional root maintenance banner", () => {
  it("keeps the application available when client creation rejects", async () => {
    createClient.mockRejectedValueOnce(new Error("Offline"));
    const root = await RootLayout({ children: "Content" });
    expect(root.props.children.props.children[1].props).toEqual({
      enabled: false,
      message: "",
    });
  });
  it("keeps the application available when the banner query rejects", async () => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => {
        throw new Error("Offline");
      },
    };
    createClient.mockResolvedValueOnce({ from: () => query });
    const root = await RootLayout({ children: "Content" });
    expect(root.props.children.props.children[1].props).toEqual({
      enabled: false,
      message: "",
    });
  });
  it("reads the banner once for requests close together, with a client made for each", async () => {
    const maybeSingle = vi.fn(async () => ({
      data: { banner_enabled: true, banner_message: "Back at 3pm" },
      error: null,
    }));
    const query = { select: () => query, eq: () => query, maybeSingle };
    createClient.mockClear();
    createClient.mockResolvedValue({ from: () => query });

    const first = await RootLayout({ children: "Content" });
    const second = await RootLayout({ children: "Content" });

    expect(maybeSingle).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledTimes(2);
    for (const root of [first, second])
      expect(root.props.children.props.children[1].props).toEqual({
        enabled: true,
        message: "Back at 3pm",
      });
  });
});

describe("root metadata", () => {
  it("sets the canonical origin and share card tags", () => {
    expect(String(metadata.metadataBase)).toBe("https://qkit.merqo.io/");
    expect(metadata.openGraph).toMatchObject({
      siteName: "QKit",
      type: "website",
    });
    expect(metadata.twitter).toMatchObject({ card: "summary_large_image" });
  });
});
