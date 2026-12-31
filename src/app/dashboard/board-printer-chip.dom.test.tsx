// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("./booths/actions", () => ({ startNewService: vi.fn() }));

import type { BoothView } from "./board-booths";
import { BoardPrinterChip } from "./board-printer-chip";

const fetchMock = vi.fn();

type Body = Record<string, unknown>;

const printer = (state: string, connector = "cloud"): Body => ({
  reachable: true,
  printer: {
    display_name: "Counter",
    connector,
    state,
    hardware_verified: true,
  },
});

let bodies: Record<string, Body> = {};

beforeEach(() => {
  bodies = {};
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => bodies[url.split("booth=")[1]!],
  }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const booth = (id: string, extra: Partial<BoothView> = {}) =>
  ({
    id,
    name: `Booth ${id}`,
    is_active: true,
    prints_labels: true,
    ...extra,
  }) as BoothView;

function renderChip(booths: BoothView[], selectedBooth?: BoothView) {
  return render(
    <BoardPrinterChip
      booths={booths}
      selectedBooth={selectedBooth}
      boothIsActive={(b) => b.is_active}
    />,
  );
}

const chip = (name: string) => screen.findByRole("button", { name });

describe("BoardPrinterChip", () => {
  it.each([
    ["Printer connected", printer("online")],
    ["Printer offline", printer("offline")],
    ["Printer offline", printer("not_set_up")],
    ["No printer", { reachable: true, printer: null }],
    ["Not printing", { reachable: false, entitled: false }],
    ["Printer not checked", { reachable: false }],
    ["Printer not checked", { reachable: false, configured: false }],
    ["Printer not checked", printer("offline", "vendor_cloud")],
    ["Printer not checked", printer("online", "vendor_cloud")],
  ])("reads %s for %j", async (label, body) => {
    bodies = { a: body };
    renderChip([booth("a")]);
    expect(await chip(label)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(label);
  });

  it("says it is checking before the first answer", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    renderChip([booth("a")]);
    expect(
      screen.getByRole("button", { name: "Checking printer" }),
    ).toBeInTheDocument();
  });

  it("renders nothing and asks nothing when no booth prints", () => {
    const { container } = renderChip([booth("a", { prints_labels: false })]);
    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the worst of several booths", async () => {
    bodies = {
      a: printer("online"),
      b: { reachable: true, printer: null },
      c: printer("offline"),
    };
    renderChip([booth("a"), booth("b"), booth("c")]);
    expect(await chip("Printer offline")).toBeInTheDocument();
  });

  it("skips paused booths on All", async () => {
    bodies = { a: printer("online"), b: printer("offline") };
    renderChip([booth("a"), booth("b", { is_active: false })]);
    expect(await chip("Printer connected")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("skips a plan-paused booth on All", async () => {
    bodies = { a: printer("online"), b: printer("offline") };
    renderChip([booth("a"), booth("b", { over_limit: true })]);
    expect(await chip("Printer connected")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a sole paused booth", false],
    ["a selected paused booth", true],
  ])("still shows %s", async (_name, selected) => {
    bodies = { a: printer("offline") };
    const paused = booth("a", { is_active: false });
    const booths = selected ? [paused, booth("b")] : [paused];
    renderChip(booths, selected ? paused : undefined);
    expect(await chip("Printer offline")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("opens a row per booth, with the PrintKit link only where one is named", async () => {
    const user = userEvent.setup();
    bodies = {
      a: {
        ...printer("offline"),
        manage_url: "https://printkit.example/p/a",
      },
      b: printer("online"),
    };
    renderChip([booth("a"), booth("b")]);
    await user.click(await chip("Printer offline"));
    expect(screen.getByText("Booth a")).toBeInTheDocument();
    expect(screen.getByText("Booth b")).toBeInTheDocument();
    expect(screen.getByText("Tickets will print.")).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: "Open PrintKit" });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "https://printkit.example/p/a");
    expect(links[0]).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("leaves out the booth name for one booth, and the link without a URL", async () => {
    const user = userEvent.setup();
    bodies = { a: printer("offline", "vendor_cloud") };
    renderChip([booth("a")]);
    await user.click(await chip("Printer not checked"));
    expect(screen.queryByText("Booth a")).toBeNull();
    expect(screen.getByText("Counter")).toBeInTheDocument();
    expect(screen.getByText(/check it at the booth/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
