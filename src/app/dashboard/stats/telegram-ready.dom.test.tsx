// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { summarizeTelegramReady } from "./telegram-ready";
import { TelegramReadyCard } from "./telegram-ready-card";

const NOW = Date.parse("2026-12-05T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

describe("summarizeTelegramReady", () => {
  it("counts sent, delivered, tapped and tap rate per window", () => {
    const [w7, w30] = summarizeTelegramReady(
      [
        {
          sent_at: daysAgo(1),
          delivered_at: daysAgo(1),
          first_tapped_at: daysAgo(1),
        },
        {
          sent_at: daysAgo(2),
          delivered_at: daysAgo(2),
          first_tapped_at: null,
        },
        { sent_at: daysAgo(3), delivered_at: null, first_tapped_at: null },
        { sent_at: daysAgo(3), delivered_at: null, first_tapped_at: null },
        {
          sent_at: daysAgo(20),
          delivered_at: null,
          first_tapped_at: daysAgo(20),
        },
      ],
      NOW,
    );
    expect(w7).toEqual({
      days: 7,
      sent: 4,
      delivered: 2,
      tapped: 1,
      tapRate: 0.25,
    });
    expect(w30).toEqual({
      days: 30,
      sent: 5,
      delivered: 2,
      tapped: 2,
      tapRate: 0.4,
    });
  });

  it("leaves delivered and tap rate unknown when nothing qualifies", () => {
    const [w7] = summarizeTelegramReady(
      [{ sent_at: daysAgo(1), delivered_at: null, first_tapped_at: null }],
      NOW,
    );
    expect(w7.delivered).toBeNull();
    expect(summarizeTelegramReady([], NOW)[0].tapRate).toBeNull();
  });
});

describe("TelegramReadyCard", () => {
  it("shows dashes in the zero state", () => {
    render(<TelegramReadyCard windows={summarizeTelegramReady([], NOW)} />);
    const week = screen.getByLabelText("Last 7 days");
    expect(screen.getByText("Telegram ready alerts")).toBeInTheDocument();
    expect(within(week).getByText("Tap rate").nextSibling).toHaveTextContent(
      "-",
    );
    expect(within(week).getByText("Delivered").nextSibling).toHaveTextContent(
      "-",
    );
    expect(within(week).getByText("Sent").nextSibling).toHaveTextContent("0");
  });

  it("renders the numbers and a rounded tap rate", () => {
    render(
      <TelegramReadyCard
        windows={summarizeTelegramReady(
          [
            {
              sent_at: daysAgo(1),
              delivered_at: daysAgo(1),
              first_tapped_at: daysAgo(1),
            },
            {
              sent_at: daysAgo(2),
              delivered_at: daysAgo(2),
              first_tapped_at: null,
            },
            {
              sent_at: daysAgo(2),
              delivered_at: daysAgo(2),
              first_tapped_at: null,
            },
          ],
          NOW,
        )}
      />,
    );
    const week = screen.getByLabelText("Last 7 days");
    expect(within(week).getByText("Sent").nextSibling).toHaveTextContent("3");
    expect(within(week).getByText("Delivered").nextSibling).toHaveTextContent(
      "3",
    );
    expect(within(week).getByText("Tapped").nextSibling).toHaveTextContent("1");
    expect(within(week).getByText("Tap rate").nextSibling).toHaveTextContent(
      "33%",
    );
  });
});
