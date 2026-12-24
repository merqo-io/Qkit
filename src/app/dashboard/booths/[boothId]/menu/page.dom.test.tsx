// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { useState } from "react";
import BoothMenuPage from "./page";

const { booth } = vi.hoisted(() => ({
  booth: {
    id: "b1",
    name: "Kopitiam Cart",
    menu_items: [] as unknown[],
    menu_categories: [],
    modifier_groups: [],
    menu_revision: 4,
    daily_cup_cap: null,
    max_items_per_order: null,
  },
}));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  requireEntitledVendor: () =>
    Promise.resolve({ vendor: { id: "v1" }, entitlement: {} }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () =>
    Promise.resolve({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: { ...booth } }),
          }),
        }),
      }),
    }),
}));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
// Like the real editor, this copies its props into state once, so it shows
// fresh data only when it is remounted.
vi.mock("../../menu-manager", () => ({
  MenuManager: (props: { initialItems: { name: string }[] }) => {
    const [items] = useState(props.initialItems);
    return <p>{items[0]?.name}</p>;
  },
}));

const item = (name: string) => ({ id: "i1", name, available: true });

const page = () =>
  BoothMenuPage({
    params: Promise.resolve({ boothId: "b1" }),
    searchParams: Promise.resolve({}),
  });

describe("BoothMenuPage reload", () => {
  it("remounts the editor on fresh data once the menu revision moves", async () => {
    booth.menu_items = [item("Kopi")];
    const { rerender } = render(await page());
    expect(screen.getByText("Kopi")).toBeInTheDocument();

    booth.menu_items = [item("Teh")];
    booth.menu_revision = 5;
    rerender(await page());

    expect(screen.getByText("Teh")).toBeInTheDocument();
  });
});
