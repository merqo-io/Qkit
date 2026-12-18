// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { parseHistoryFilters } from "@/lib/vendor-orders/filters";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

import { HistoryControls } from "./history-controls";

function lastParams(): URLSearchParams {
  const href = push.mock.calls.at(-1)?.[0] as string;
  return new URL(href, "http://x").searchParams;
}

describe("HistoryControls", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    push.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("keeps a chip choice and the typed query when the chip is clicked mid-debounce", () => {
    render(<HistoryControls filters={parseHistoryFilters({})} booths={[]} />);
    fireEvent.change(screen.getByLabelText("Search orders"), {
      target: { value: "kopi" },
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.click(screen.getByRole("radio", { name: "PayNow" }));
    expect(push).toHaveBeenCalledTimes(1);
    expect(lastParams().get("q")).toBe("kopi");
    expect(lastParams().get("kind")).toBe("paynow");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("navigates with the query after the debounce", () => {
    render(<HistoryControls filters={parseHistoryFilters({})} booths={[]} />);
    fireEvent.change(screen.getByLabelText("Search orders"), {
      target: { value: "teh" },
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(push).toHaveBeenCalledTimes(1);
    expect(lastParams().get("q")).toBe("teh");
  });

  it("follows the q prop when it changes from outside", () => {
    const { rerender } = render(
      <HistoryControls
        filters={parseHistoryFilters({ q: "old" })}
        booths={[]}
      />,
    );
    expect(screen.getByLabelText("Search orders")).toHaveProperty(
      "value",
      "old",
    );
    rerender(<HistoryControls filters={parseHistoryFilters({})} booths={[]} />);
    expect(screen.getByLabelText("Search orders")).toHaveProperty("value", "");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(push).not.toHaveBeenCalled();
  });

  it("does not overwrite text being typed when the prop is unchanged", () => {
    const filters = parseHistoryFilters({});
    const { rerender } = render(
      <HistoryControls filters={filters} booths={[]} />,
    );
    fireEvent.change(screen.getByLabelText("Search orders"), {
      target: { value: "mid" },
    });
    rerender(<HistoryControls filters={{ ...filters }} booths={[]} />);
    expect(screen.getByLabelText("Search orders")).toHaveProperty(
      "value",
      "mid",
    );
  });
});
