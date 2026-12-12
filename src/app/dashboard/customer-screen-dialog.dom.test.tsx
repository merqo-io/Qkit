// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import {
  CustomerScreenButton,
  customerScreenUrl,
} from "./customer-screen-dialog";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("react-qr-code", () => ({
  default: ({ value }: { value: string }) => (
    <div data-testid="qr" data-value={value} />
  ),
}));

const KOPI = { id: "b-kopi", name: "Kopi Cart" };
const TEH = { id: "b-teh", name: "Teh Stand" };
const urlFor = (id: string) => customerScreenUrl(window.location.origin, id);

let open: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  open = vi.fn().mockReturnValue({});
  vi.stubGlobal("open", open);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function openDialog() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Customer screen" }));
  await screen.findByRole("dialog");
  return user;
}

describe("customerScreenUrl", () => {
  it("points at the booth's public queue display", () => {
    expect(customerScreenUrl("https://qkit.example", "b1")).toBe(
      "https://qkit.example/order/b1/display",
    );
  });
});

describe("CustomerScreenButton", () => {
  it("renders nothing for a vendor with no booth", () => {
    const { container } = render(<CustomerScreenButton booths={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("opens the screen in its own window, to drag onto a TV", async () => {
    render(<CustomerScreenButton booths={[KOPI]} />);
    const user = await openDialog();
    await user.click(screen.getByRole("button", { name: "Open the screen" }));

    expect(open).toHaveBeenCalledWith(
      urlFor(KOPI.id),
      `qkit-screen-${KOPI.id}`,
      expect.stringContaining("popup"),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says so when the browser blocks the window", async () => {
    open.mockReturnValue(null);
    render(<CustomerScreenButton booths={[KOPI]} />);
    const user = await openDialog();
    await user.click(screen.getByRole("button", { name: "Open the screen" }));

    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("blocked the window"),
    );
  });

  it("offers a code to scan and a link to copy for another device", async () => {
    render(<CustomerScreenButton booths={[KOPI]} />);
    const user = await openDialog();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined);

    expect(screen.getByTestId("qr")).toHaveAttribute(
      "data-value",
      urlFor(KOPI.id),
    );
    await user.pointer({
      keys: "[TouchA]",
      target: screen.getByRole("button", { name: "Copy the link" }),
    });
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(urlFor(KOPI.id)),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Copied");
  });

  it("on the All tab opens on the booth last used, and remembers the one opened", async () => {
    window.localStorage.setItem("qkit:last-board-booth", TEH.id);
    render(<CustomerScreenButton booths={[KOPI, TEH]} />);
    const user = await openDialog();

    expect(screen.getByRole("radio", { name: TEH.name })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: KOPI.name }));
    expect(window.localStorage.getItem("qkit:last-board-booth")).toBe(KOPI.id);
  });

  it("has no booth picker for a single booth", async () => {
    render(<CustomerScreenButton booths={[KOPI]} />);
    await openDialog();
    expect(screen.queryByRole("radiogroup")).not.toBeInTheDocument();
  });

  it("starts on the booth the board is filtered to, and switches booth", async () => {
    render(
      <CustomerScreenButton booths={[KOPI, TEH]} defaultBoothId={TEH.id} />,
    );
    const user = await openDialog();

    expect(screen.getByRole("radio", { name: TEH.name })).toBeChecked();
    expect(screen.getByTestId("qr")).toHaveAttribute(
      "data-value",
      urlFor(TEH.id),
    );

    await user.click(screen.getByRole("radio", { name: KOPI.name }));
    expect(screen.getByTestId("qr")).toHaveAttribute(
      "data-value",
      urlFor(KOPI.id),
    );
  });

  it("switches booth by touch on the label row", async () => {
    render(
      <CustomerScreenButton booths={[KOPI, TEH]} defaultBoothId={TEH.id} />,
    );
    const user = await openDialog();

    await user.pointer({
      keys: "[TouchA]",
      target: screen.getByRole("radio", { name: KOPI.name }),
    });

    expect(screen.getByRole("radio", { name: KOPI.name })).toBeChecked();
    expect(screen.getByTestId("qr")).toHaveAttribute(
      "data-value",
      urlFor(KOPI.id),
    );
  });

  it("switches booth with the arrow keys", async () => {
    render(
      <CustomerScreenButton booths={[KOPI, TEH]} defaultBoothId={KOPI.id} />,
    );
    const user = await openDialog();

    await user.click(screen.getByRole("radio", { name: KOPI.name }));
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: TEH.name })).toHaveFocus();
    await user.keyboard(" ");

    expect(screen.getByRole("radio", { name: TEH.name })).toBeChecked();
    expect(screen.getByTestId("qr")).toHaveAttribute(
      "data-value",
      urlFor(TEH.id),
    );
  });

  it("names an icon-only trigger in text on touch screens", () => {
    render(<CustomerScreenButton booths={[KOPI]} iconOnly />);
    const trigger = screen.getByRole("button", { name: "Customer screen" });
    expect(trigger).toHaveTextContent("Customer screen");
    expect(trigger.querySelector("span")).toHaveClass(
      "hidden",
      "pointer-coarse:inline",
    );
    expect(trigger).toHaveClass(
      "pointer-coarse:h-11",
      "pointer-coarse:min-w-11",
    );
  });

  it("falls back to the first booth when none is selected", async () => {
    render(<CustomerScreenButton booths={[KOPI, TEH]} />);
    await openDialog();
    expect(screen.getByRole("radio", { name: KOPI.name })).toBeChecked();
  });

  describe("booth picker by count", () => {
    const many = Array.from({ length: 6 }, (_, n) => ({
      id: `b-${n}`,
      name: `Booth ${n}`,
    }));

    it("shows radio pills for 3 booths", async () => {
      render(<CustomerScreenButton booths={many.slice(0, 3)} />);
      await openDialog();
      expect(screen.getAllByRole("radio")).toHaveLength(3);
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    });

    it("shows a Booth select for 6 booths and switches on choose", async () => {
      render(<CustomerScreenButton booths={many} />);
      const user = await openDialog();
      expect(screen.queryByRole("radio")).not.toBeInTheDocument();

      await user.click(screen.getByRole("combobox", { name: "Booth" }));
      await user.click(await screen.findByRole("option", { name: "Booth 4" }));

      expect(screen.getByTestId("qr")).toHaveAttribute(
        "data-value",
        urlFor("b-4"),
      );
      expect(window.localStorage.getItem("qkit:customer-screen-booth")).toBe(
        "b-4",
      );
    });

    it("preselects the remembered booth on open", async () => {
      window.localStorage.setItem("qkit:customer-screen-booth", "b-5");
      render(<CustomerScreenButton booths={many} defaultBoothId="b-1" />);
      await openDialog();
      expect(screen.getByTestId("qr")).toHaveAttribute(
        "data-value",
        urlFor("b-5"),
      );
    });

    it("ignores a remembered booth that no longer exists", async () => {
      window.localStorage.setItem("qkit:customer-screen-booth", "gone");
      render(<CustomerScreenButton booths={many} defaultBoothId="b-2" />);
      await openDialog();
      expect(screen.getByTestId("qr")).toHaveAttribute(
        "data-value",
        urlFor("b-2"),
      );
    });
  });
});
