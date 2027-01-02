// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { formatDateTime } from "@merqo/ui";

import { ConnectionNotice, StatusBox } from "./order-status-parts";
import { statusCopy } from "./order-status-copy";
import type { OrderStatus } from "@/lib/types";

const PLACED = "2026-12-01T02:00:00Z";
const DONE = "2026-12-01T02:10:00Z";
const REFUND = "If you already paid, show this page to the booth for a refund.";

const copy = (status: OrderStatus, paymentSent = false) =>
  statusCopy(status, {
    needsArrival: false,
    awaitingPayment: false,
    paymentSent,
  });

// getByText also fails on a repeat, so each shown line appears exactly once.
const expectTexts = (shown: string[], hidden: string[]) => {
  for (const text of shown) expect(screen.getByText(text)).toBeInTheDocument();
  for (const text of hidden)
    expect(screen.queryByText(text)).not.toBeInTheDocument();
};

const AHEAD = "2 orders ahead of you";
const ABOUT = "Ready in about";

describe("StatusBox split", () => {
  it.each([
    ["preparing", 300, [ABOUT, "4-6 min", "Making it"], []],
    ["confirmed", null, [AHEAD, "In the queue"], [ABOUT]],
    ["preparing", null, ["Making it"], [AHEAD, ABOUT]],
  ] as const)(
    "%s with %s seconds to wait",
    (status, seconds, shown, hidden) => {
      render(
        <StatusBox
          status={status}
          copy={copy(status)}
          split
          wait={{ seconds, ordersAhead: 2 }}
        />,
      );
      expect(screen.getByRole("status")).toHaveTextContent(/^Now/);
      expectTexts([...shown], [...hidden]);
    },
  );
});

const CANCELLED = "This order was cancelled";
const REASON = "The booth will not be making it.";
const TITLE = "Collected. Enjoy!";
const ORDERED = ["Ordered", formatDateTime(PLACED)];
const COLLECTED = ["Collected", formatDateTime(DONE)];

describe("StatusBox on a finished order", () => {
  const OLD = "Thanks for ordering.";
  it.each([
    ["completed", DONE, [TITLE, ...ORDERED, ...COLLECTED], [OLD]],
    ["completed", null, ORDERED, ["Collected"]],
    ["cancelled", null, [CANCELLED, REFUND, ...ORDERED], [REASON]],
  ] as const)("%s, collected at %s", (status, completedAt, shown, hidden) => {
    render(
      <StatusBox
        status={status}
        copy={copy(status, status === "cancelled")}
        times={{ placedAt: PLACED, completedAt }}
      />,
    );
    expectTexts([...shown], [...hidden]);
  });
});

describe("ConnectionNotice", () => {
  it("stays quiet on a finished order", () => {
    render(
      <ConnectionNotice
        status="completed"
        misses={5}
        lastCheckedAt={null}
        offline={false}
      />,
    );
    expect(screen.queryByText(/No connection/)).not.toBeInTheDocument();
  });
});
