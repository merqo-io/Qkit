// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MenuManager } from "./menu-manager";
import type { Entitlement } from "@/lib/plan";
import type { MenuItemFormInput } from "@/lib/schemas";
import type { OptionGroup } from "@/lib/types";

const { saveMenuItems, saveMenuCategories, saveModifierGroups } = vi.hoisted(
  () => ({
    saveMenuItems: vi.fn(),
    saveMenuCategories: vi.fn(),
    saveModifierGroups: vi.fn(),
  }),
);
vi.mock("./actions", () => ({
  saveMenuItems,
  saveMenuCategories,
  saveModifierGroups,
}));
vi.mock("@/app/actions/events", () => ({ logEvent: vi.fn() }));

vi.mock("./menu-editor", () => ({
  MenuEditor: ({
    items,
    onChange,
  }: {
    items: MenuItemFormInput[];
    onChange: (next: MenuItemFormInput[]) => void;
  }) => (
    <ul>
      {items.map((it) => (
        <li key={it.id} data-testid={`item-${it.id}`}>
          <span data-testid={`name-${it.id}`}>{it.name}</span>
          {(it.option_groups ?? [])
            .map((g) => `${g.label}:${g.shared_id ?? "own"}`)
            .join(",")}
          <button
            type="button"
            onClick={() =>
              onChange(
                items.map((x) =>
                  x.id === it.id ? { ...x, name: `${x.name}-edited` } : x,
                ),
              )
            }
          >
            {`Rename ${it.id}`}
          </button>
        </li>
      ))}
    </ul>
  ),
}));

const { toastError, toastSuccess } = vi.hoisted(() => ({
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: toastError, success: toastSuccess }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const PRO: Entitlement = {
  tier: "qkit",
  maxBooths: null,
  maxMenuItems: null,
  maxOptionGroupsPerItem: null,
  autoCloseHours: true,
  stockCaps: true,
  statsRanges: ["24h"],
  founder: false,
  eventPass: null,
  counterOps: true,
  cardThemes: true,
  discountCodes: true,
  statsSince: null,
};
const BOOTH_ID = "00000000-0000-4000-8000-000000000001";

const SUGAR: OptionGroup = {
  id: "lib-sugar",
  label: "Sugar level",
  choices: [{ id: "c0", label: "0%" }],
};

function item(id: string, groups: OptionGroup[]): MenuItemFormInput {
  return {
    id,
    name: id,
    description: "",
    price_cents: 100,
    image_url: null,
    available: true,
    option_groups: groups,
  };
}

function renderManager() {
  render(
    <MenuManager
      menuRevision={4}
      vendorId="v1"
      boothId={BOOTH_ID}
      boothName="Cart"
      entitlement={PRO}
      initialLibrary={[SUGAR]}
      initialItems={[
        item("a", [{ ...SUGAR, id: "ga", shared_id: "lib-sugar" }]),
        item("b", [{ ...SUGAR, id: "gb", shared_id: "lib-sugar" }]),
      ]}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  saveMenuItems.mockResolvedValue({ success: true, revision: 5 });
  saveMenuCategories.mockResolvedValue({ success: true });
  saveModifierGroups.mockResolvedValue({ success: true, revision: 5 });
});

describe("MenuManager reusable groups", () => {
  it("deleting a library group unlinks every item copy but keeps it", async () => {
    const user = userEvent.setup();
    renderManager();
    expect(screen.getByTestId("item-a")).toHaveTextContent(
      "Sugar level:lib-sugar",
    );
    await user.click(screen.getByRole("button", { name: "Remove group" }));
    await user.click(screen.getByRole("button", { name: "Delete group" }));

    expect(screen.getByTestId("item-a")).toHaveTextContent("Sugar level:own");
    expect(screen.getByTestId("item-b")).toHaveTextContent("Sugar level:own");
  });

  it("renames linked copies live and saves the library", async () => {
    const user = userEvent.setup();
    renderManager();
    await user.type(screen.getByLabelText("Option group name"), "s");
    expect(screen.getByTestId("item-a")).toHaveTextContent(
      "Sugar levels:lib-sugar",
    );
    await user.click(
      screen.getByRole("button", { name: "Save reusable groups" }),
    );

    await waitFor(() =>
      expect(saveModifierGroups).toHaveBeenCalledWith(
        BOOTH_ID,
        [expect.objectContaining({ label: "Sugar levels" })],
        4,
      ),
    );
    expect(toastSuccess).toHaveBeenCalledWith("Reusable groups saved");
  });

  it("toasts the reload error when the library save conflicts", async () => {
    const user = userEvent.setup();
    saveModifierGroups.mockResolvedValue({
      success: false,
      error: "The menu changed elsewhere. Reload the page.",
    });
    renderManager();
    await user.type(screen.getByLabelText("Option group name"), "s");
    await user.click(
      screen.getByRole("button", { name: "Save reusable groups" }),
    );

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "The menu changed elsewhere. Reload the page.",
      ),
    );
  });

  it("saves the library before the items and stops if it conflicts", async () => {
    const user = userEvent.setup();
    saveModifierGroups.mockResolvedValue({ success: false, error: "Reload" });
    renderManager();
    await user.type(screen.getByLabelText("Option group name"), "s");
    await user.click(screen.getByRole("button", { name: "Save menu" }));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Reload"));
    expect(saveMenuItems).not.toHaveBeenCalled();
  });
});

describe("MenuManager reusable groups save coordination", () => {
  it("disables both save buttons while the library save is pending", async () => {
    const user = userEvent.setup();
    let release: (v: { success: true }) => void = () => {};
    saveModifierGroups.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    renderManager();
    await user.type(screen.getByLabelText("Option group name"), "s");
    await user.click(
      screen.getByRole("button", { name: "Save reusable groups" }),
    );

    expect(screen.getByRole("button", { name: "Save menu" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Saving/ })).toBeDisabled();
    release({ success: true });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save menu" })).toBeEnabled(),
    );
  });

  it("keeps an item edit made while a library save is in flight", async () => {
    const user = userEvent.setup();
    let release: (v: { success: true }) => void = () => {};
    saveModifierGroups.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    renderManager();
    await user.type(screen.getByLabelText("Option group name"), "s");
    await user.click(
      screen.getByRole("button", { name: "Save reusable groups" }),
    );
    await user.click(screen.getByRole("button", { name: "Rename a" }));
    release({ success: true });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());

    expect(screen.getByTestId("name-a")).toHaveTextContent("a-edited");
    expect(screen.getByTestId("item-a")).toHaveTextContent(
      "Sugar levels:lib-sugar",
    );
  });

  it("does not ask before leaving after a library-only save", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderManager();
    await user.type(screen.getByLabelText("Option group name"), "s");
    await user.click(
      screen.getByRole("button", { name: "Save reusable groups" }),
    );
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it("keeps saving the menu when the library has an empty-label group", async () => {
    const user = userEvent.setup();
    renderManager();
    await user.click(
      screen.getByRole("button", { name: /New reusable group/ }),
    );
    await user.click(screen.getByRole("button", { name: "Save menu" }));

    await waitFor(() => expect(saveMenuItems).toHaveBeenCalled());
    expect(saveModifierGroups).toHaveBeenCalledWith(
      BOOTH_ID,
      [expect.objectContaining({ label: "Sugar level" })],
      4,
    );
    expect(saveMenuItems.mock.calls[0]![1][0].option_groups).toEqual([
      expect.objectContaining({ label: "Sugar level", shared_id: "lib-sugar" }),
    ]);
  });

  it("blocks a library rename that clashes with a group on an item", async () => {
    const user = userEvent.setup();
    render(
      <MenuManager
        menuRevision={4}
        vendorId="v1"
        boothId={BOOTH_ID}
        boothName="Cart"
        entitlement={PRO}
        initialLibrary={[SUGAR]}
        initialItems={[
          item("a", [
            { ...SUGAR, id: "ga", shared_id: "lib-sugar" },
            { id: "own", label: "Size", choices: [{ id: "s", label: "S" }] },
          ]),
        ]}
      />,
    );
    const name = screen.getByLabelText("Option group name");
    await user.clear(name);
    await user.type(name, "Size");
    await user.click(
      screen.getByRole("button", { name: "Save reusable groups" }),
    );

    expect(toastError).toHaveBeenCalledWith(
      expect.stringContaining("same name"),
    );
    expect(saveModifierGroups).not.toHaveBeenCalled();
  });
});
