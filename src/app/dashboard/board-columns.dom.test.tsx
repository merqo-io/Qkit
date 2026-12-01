// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@merqo/ui/primitives";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BoardOrder } from "@/lib/types";
import { BoardColumns, type BatchControls } from "./board-columns";

const completed = {
  id: "d",
  status: "completed",
  booth_id: "b1",
  payment_status: "not_required",
} as unknown as BoardOrder;

function batch(overrides: Partial<BatchControls> = {}): BatchControls {
  return {
    selectMode: false,
    preparingIds: [],
    readyIds: [],
    batchableIds: [],
    startableIds: [],
    advancing: false,
    paymentById: new Map(),
    advanceSelected: vi.fn(),
    onStartSelect: vi.fn(),
    ...overrides,
  };
}

function renderColumns(controls: BatchControls) {
  render(
    <BoardColumns
      incoming={[]}
      preparing={[]}
      ready={[completed]}
      showReadyColumn
      phoneSection="ready"
      onPhoneSectionChange={vi.fn()}
      batch={controls}
      renderCard={(o) => <div key={o.id}>card {o.id}</div>}
    />,
    { wrapper: TooltipProvider },
  );
}

describe("BoardColumns Ready header", () => {
  afterEach(cleanup);

  it("offers no Select for a column holding only picked-up orders", () => {
    renderColumns(batch());
    expect(screen.getByText("card d")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^select$/i }),
    ).not.toBeInTheDocument();
  });

  it("offers Select once an order is waiting for pickup", () => {
    renderColumns(batch({ readyIds: ["r"], batchableIds: ["r"] }));
    expect(
      screen.getByRole("button", { name: /^select$/i }),
    ).toBeInTheDocument();
  });
});

describe("BoardColumns without a Ready column", () => {
  afterEach(cleanup);

  const making = { id: "m", status: "preparing" } as unknown as BoardOrder;
  const waiting = { id: "r", status: "ready" } as unknown as BoardOrder;

  function renderTwo() {
    render(
      <BoardColumns
        incoming={[]}
        preparing={[making]}
        ready={[waiting]}
        showReadyColumn={false}
        phoneSection="ready"
        onPhoneSectionChange={vi.fn()}
        batch={batch({ preparingIds: ["m"], readyIds: ["r"] })}
        renderCard={(o) => <div key={o.id}>card {o.id}</div>}
      />,
      { wrapper: TooltipProvider },
    );
  }

  it("shows only Incoming and Preparing, ready orders last in Preparing", () => {
    renderTwo();
    expect(
      screen.queryByRole("heading", { name: /^ready/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Preparing (2)" }),
    ).toBeInTheDocument();
    const cards = screen.getAllByText(/^card /).map((n) => n.textContent);
    expect(cards).toEqual(["card m", "card r"]);
  });

  it("drops the Ready tab and counts ready orders under Preparing", () => {
    renderTwo();
    expect(
      screen.queryByRole("button", { name: /^ready \(/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Preparing (2)", pressed: true }),
    ).toBeInTheDocument();
  });
});
