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

describe("StatusBox split", () => {
  it("shows what is happening beside a time estimate", () => {
    render(
      <StatusBox
        status="preparing"
        copy={copy("preparing")}
        split
        wait={{ seconds: 300, ordersAhead: 2 }}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("NowMaking it");
    expect(screen.getByText("Ready in about")).toBeInTheDocument();
    expect(screen.getByText("4-6 min")).toBeInTheDocument();
  });

  it("falls back to the place in the queue without a time estimate", () => {
    render(
      <StatusBox
        status="confirmed"
        copy={copy("confirmed")}
        split
        wait={{ seconds: null, ordersAhead: 2 }}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("NowIn the queue");
    expect(screen.getByText("2 orders ahead of you")).toBeInTheDocument();
    expect(screen.queryByText("Ready in about")).not.toBeInTheDocument();
  });

  it("drops the second half when there is nothing to estimate", () => {
    render(
      <StatusBox
        status="preparing"
        copy={copy("preparing")}
        split
        wait={{ seconds: null, ordersAhead: 2 }}
      />,
    );
    expect(screen.queryByText("2 orders ahead of you")).not.toBeInTheDocument();
    expect(screen.queryByText("Ready in about")).not.toBeInTheDocument();
  });
});

describe("StatusBox on a finished order", () => {
  it("shows when a collected order was ordered and collected", () => {
    render(
      <StatusBox
        status="completed"
        copy={copy("completed")}
        times={{ placedAt: PLACED, completedAt: DONE }}
      />,
    );
    expect(screen.getByText("Collected. Enjoy!")).toBeInTheDocument();
    expect(screen.getByText(formatDateTime(PLACED))).toBeInTheDocument();
    expect(screen.getByText(formatDateTime(DONE))).toBeInTheDocument();
    expect(screen.queryByText("Thanks for ordering.")).not.toBeInTheDocument();
  });

  it("leaves the collected row out when the time was not recorded", () => {
    render(
      <StatusBox
        status="completed"
        copy={copy("completed")}
        times={{ placedAt: PLACED, completedAt: null }}
      />,
    );
    expect(screen.getByText("Ordered")).toBeInTheDocument();
    expect(screen.queryByText("Collected")).not.toBeInTheDocument();
  });

  it.each([false, true])(
    "gives a cancelled order its reason, the refund line once and when it was ordered (paid: %s)",
    (paid) => {
      render(
        <StatusBox
          status="cancelled"
          copy={copy("cancelled", paid)}
          times={{ placedAt: PLACED, completedAt: null }}
        />,
      );
      expect(screen.getByText("This order was cancelled")).toBeInTheDocument();
      expect(screen.getAllByText(REFUND)).toHaveLength(1);
      expect(
        screen.queryByText("The booth will not be making it.") !== null,
      ).toBe(!paid);
      expect(screen.getByText(formatDateTime(PLACED))).toBeInTheDocument();
      expect(screen.queryByText("Collected")).not.toBeInTheDocument();
    },
  );
});

describe("ConnectionNotice", () => {
  const notice = { lastCheckedAt: null, offline: false };

  it("waits for a second miss", () => {
    render(<ConnectionNotice status="preparing" misses={1} {...notice} />);
    expect(screen.queryByText(/No connection/)).not.toBeInTheDocument();
  });

  it("says so after two misses", () => {
    render(<ConnectionNotice status="preparing" misses={2} {...notice} />);
    expect(screen.getByRole("status")).toHaveTextContent("No connection.");
  });

  it("stays quiet on a finished order", () => {
    render(<ConnectionNotice status="completed" misses={5} {...notice} />);
    expect(screen.queryByText(/No connection/)).not.toBeInTheDocument();
  });
});
