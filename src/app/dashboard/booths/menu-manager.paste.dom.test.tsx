// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MenuManager } from "./menu-manager";
import type { Entitlement } from "@/lib/plan";

const { saveMenuItems, saveMenuCategories, seedSampleMenu } = vi.hoisted(
  () => ({
    saveMenuItems: vi.fn(),
    saveMenuCategories: vi.fn(),
    seedSampleMenu: vi.fn(),
  }),
);
vi.mock("./actions", () => ({ saveMenuItems, saveMenuCategories }));
vi.mock("./seed-sample-menu", () => ({ seedSampleMenu }));

// MenuEditor's own add/edit/remove/reorder behavior is covered by
// menu-editor.dom.test.tsx — stub it here to a plain list so this file stays
// isolated to MenuManager's own state wiring (save/export/import).
vi.mock("./menu-editor", () => ({
  MenuEditor: ({ items }: { items: { id: string; name: string }[] }) => (
    <ul>
      {items.map((it) => (
        <li key={it.id}>{it.name}</li>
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

const routerReplace = vi.fn();
const routerPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: routerReplace, push: routerPush }),
}));

const ENTITLEMENT: Entitlement = {
  tier: "free",
  maxBooths: 1,
  maxMenuItems: 6,
  maxOptionGroupsPerItem: 3,
  autoCloseHours: false,
  stockCaps: false,
  statsRanges: ["24h"],
  founder: false,
  eventPass: null,
  counterOps: false,
  cardThemes: false,
  discountCodes: false,
  statsSince: null,
};

const BOOTH_ID = "00000000-0000-4000-8000-000000000001";

function renderManager() {
  return render(
    <MenuManager
      vendorId="v1"
      boothId={BOOTH_ID}
      boothName="Kopitiam Cart"
      menuRevision={4}
      entitlement={ENTITLEMENT}
      initialItems={[]}
    />,
  );
}

async function paste(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(
    screen.getByRole("button", { name: "Paste from spreadsheet" }),
  );
  await user.click(screen.getByLabelText("Spreadsheet rows"));
  await user.paste(text);
  await user.click(screen.getByRole("button", { name: "Preview items" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn(() => "blob:mock");
  URL.revokeObjectURL = vi.fn();
});

describe("MenuManager paste import", () => {
  it("previews tab-separated rows, flags the bad one and adds only valid items", async () => {
    const user = userEvent.setup();
    renderManager();
    await paste(user, "Teh\t\t1.20\nKopi\t\tabc\nMilo\t\t2.00");

    expect(await screen.findByText(/2 of 3 rows ready/)).toBeInTheDocument();
    expect(screen.getByText(/Row 3:/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add to menu" }));

    expect(await screen.findByText("Teh")).toBeInTheDocument();
    expect(screen.getByText("Milo")).toBeInTheDocument();
    expect(screen.queryByText("Kopi")).not.toBeInTheDocument();
    expect(toastSuccess).toHaveBeenCalledWith("Imported 2 items");
  });

  it("accepts CSV text and reports an empty paste", async () => {
    const user = userEvent.setup();
    renderManager();
    await user.click(
      screen.getByRole("button", { name: "Paste from spreadsheet" }),
    );
    await user.click(screen.getByRole("button", { name: "Preview items" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/at least one row/);

    await user.click(screen.getByLabelText("Spreadsheet rows"));
    await user.paste("name,price\nTeh,1.20");
    await user.click(screen.getByRole("button", { name: "Preview items" }));
    expect(await screen.findByText(/1 of 1 rows ready/)).toBeInTheDocument();
  });

  it("downloads the template from the paste panel", async () => {
    const user = userEvent.setup();
    renderManager();
    await user.click(
      screen.getByRole("button", { name: "Paste from spreadsheet" }),
    );
    const buttons = screen.getAllByRole("button", {
      name: "Download template",
    });
    await user.click(buttons[buttons.length - 1]!);
    expect(URL.createObjectURL).toHaveBeenCalled();
  });

  it("warns about the plan cap and imports only up to it", async () => {
    const user = userEvent.setup();
    renderManager();
    await paste(
      user,
      ["A", "B", "C", "D", "E", "F", "G", "H"]
        .map((n) => `${n}\t\t1`)
        .join("\n"),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /allows 6 items\. 2 new items will be skipped/,
    );
    expect(document.activeElement).toHaveTextContent(/8 of 8 rows ready/);
    await user.click(screen.getByRole("button", { name: "Add to menu" }));
    expect(toastSuccess).toHaveBeenCalledWith(
      expect.stringContaining("Imported 6 items. 2 skipped"),
    );
    expect(screen.queryByText("H")).not.toBeInTheDocument();
  });

  it("keeps the pasted text after cancelling the preview", async () => {
    const user = userEvent.setup();
    renderManager();
    await paste(user, "Teh\t\t1.20");
    const cancels = screen.getAllByRole("button", { name: "Cancel" });
    await user.click(cancels[0]!);
    await user.click(
      screen.getByRole("button", { name: "Paste from spreadsheet" }),
    );
    expect(screen.getByLabelText("Spreadsheet rows")).toHaveValue(
      "Teh\t\t1.20",
    );
  });
});
