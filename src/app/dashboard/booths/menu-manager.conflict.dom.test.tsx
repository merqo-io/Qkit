// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MenuManager } from "./menu-manager";
import { MENU_CONFLICT_ERROR } from "./menu-conflict";
import { ENTITLEMENTS } from "@/lib/plan.fixtures";

const {
  saveMenuItems,
  saveMenuCategories,
  saveModifierGroups,
  routerRefresh,
  toastError,
} = vi.hoisted(() => ({
  saveMenuItems: vi.fn(),
  saveMenuCategories: vi.fn(),
  saveModifierGroups: vi.fn(),
  routerRefresh: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("./actions", () => ({
  saveMenuItems,
  saveMenuCategories,
  saveModifierGroups,
}));
vi.mock("./seed-sample-menu", () => ({ seedSampleMenu: vi.fn() }));
vi.mock("./menu-editor", () => ({
  MenuEditor: ({ items }: { items: { id: string; name: string }[] }) => (
    <ul>
      {items.map((it) => (
        <li key={it.id}>{it.name}</li>
      ))}
    </ul>
  ),
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: toastError, success: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: vi.fn(),
    push: vi.fn(),
    refresh: routerRefresh,
  }),
}));

const BOOTH_ID = "00000000-0000-4000-8000-000000000001";

function renderManager() {
  render(
    <MenuManager
      vendorId="v1"
      boothId={BOOTH_ID}
      boothName="Kopitiam Cart"
      entitlement={ENTITLEMENTS.free}
      menuRevision={4}
      initialItems={[
        {
          id: "i1",
          name: "Kopi O",
          description: "",
          image_url: null,
          available: true,
        },
      ]}
      initialLibrary={[
        {
          id: "lib-sugar",
          label: "Sugar level",
          choices: [{ id: "less", label: "Less", price_delta_cents: 0 }],
        },
      ]}
    />,
  );
}

const saveMenu = () =>
  userEvent.click(screen.getByRole("button", { name: "Save menu" }));

beforeEach(() => {
  vi.clearAllMocks();
  saveMenuItems.mockResolvedValue({ success: true, revision: 6 });
  saveMenuCategories.mockResolvedValue({ success: true });
  saveModifierGroups.mockResolvedValue({ success: true, revision: 5 });
});

describe("MenuManager stale draft", () => {
  it("keeps the draft, writes no categories and offers a reload", async () => {
    saveMenuItems.mockResolvedValue({
      success: false,
      error: MENU_CONFLICT_ERROR,
    });
    renderManager();
    await saveMenu();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      MENU_CONFLICT_ERROR,
    );
    expect(screen.getByText("Kopi O")).toBeInTheDocument();
    expect(saveMenuCategories).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole("button", { name: "Reload latest" }),
    );
    expect(routerRefresh).toHaveBeenCalled();
  });

  it("shows which item is wrong, with no reload offer", async () => {
    saveMenuItems.mockResolvedValue({
      success: false,
      error: "Item 3: add a name",
    });
    renderManager();
    await saveMenu();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Item 3: add a name",
    );
    expect(screen.queryByRole("button", { name: "Reload latest" })).toBeNull();
  });
});

describe("MenuManager invalid item in a sectioned menu", () => {
  const row = (id: string, name: string, category: string | null) => ({
    id,
    name,
    description: "",
    image_url: null,
    available: true,
    category,
  });

  // Stored order differs from the order the editor shows: Drinks, Food, rest.
  const items = [
    row("a", "Toast", "food"),
    row("b", "Water", null),
    row("c", "", "drinks"),
  ];

  it.each([
    [2, "name", "Item 1 in Drinks: add a name"],
    [0, "price_cents", "Item 1 in Food (Toast): enter a valid price"],
    [1, "stock", "Item 1 in No section (Water): enter a valid stock number"],
  ])(
    "numbers index %i where the editor shows it",
    async (index, field, text) => {
      saveMenuItems.mockResolvedValue({
        success: false,
        error: "unused",
        invalidItem: { index, field },
      });
      render(
        <MenuManager
          vendorId="v1"
          boothId={BOOTH_ID}
          boothName="Kopitiam Cart"
          entitlement={ENTITLEMENTS.free}
          menuRevision={4}
          initialItems={items}
          initialCategories={[
            { id: "drinks", label: "Drinks" },
            { id: "food", label: "Food" },
          ]}
        />,
      );
      await saveMenu();

      expect(await screen.findByRole("alert")).toHaveTextContent(text);
    },
  );
});

describe("MenuManager revision tracking", () => {
  it("sends the returned revision on the next save from the same tab", async () => {
    saveMenuCategories.mockResolvedValueOnce({
      success: false,
      error: "Could not save categories",
    });
    renderManager();
    await saveMenu();
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    await saveMenu();

    await waitFor(() => expect(saveMenuItems).toHaveBeenCalledTimes(2));
    expect(saveMenuItems.mock.calls.map((call) => call[2])).toEqual([4, 6]);
  });

  it("saves items with the revision a library save returned", async () => {
    renderManager();
    await userEvent.type(screen.getByLabelText("Option group name"), "s");
    await userEvent.click(
      screen.getByRole("button", { name: "Save reusable groups" }),
    );
    await waitFor(() => expect(saveModifierGroups).toHaveBeenCalled());
    await saveMenu();

    await waitFor(() => expect(saveMenuItems).toHaveBeenCalled());
    expect(saveModifierGroups.mock.calls[0]![2]).toBe(4);
    expect(saveMenuItems.mock.calls[0]![2]).toBe(5);
  });
});
