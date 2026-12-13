// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, render } from "@testing-library/react";
import { DashboardTour } from "./dashboard-tour";
import type { TourDefinition } from "@merqo/ui";

// The tour mechanism itself (driver.js lifecycle, auto-run/replay timing,
// mark-seen-once semantics, popover styling, route-to-tour matching) is
// owned and tested by @merqo/ui's own DashboardTour/DashboardTours. This
// file's job is narrower: confirm qkit wires the right props through to
// DashboardTours.
const mocks = vi.hoisted(() => {
  const state = { pathname: "/dashboard", lastProps: null as unknown };
  return {
    state,
    markTourSeen: vi.fn(() => Promise.resolve()),
    refresh: vi.fn(),
    SharedDashboardTours: vi.fn((props: unknown) => {
      state.lastProps = props;
      return null;
    }),
  };
});

vi.mock("@merqo/ui", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  DashboardTours: mocks.SharedDashboardTours,
}));
vi.mock("@/app/dashboard/tour-actions", () => ({
  markTourSeen: mocks.markTourSeen,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => mocks.state.pathname,
  useRouter: () => ({ refresh: mocks.refresh }),
}));

type DashboardToursProps = {
  tours: TourDefinition[];
  pathname: string;
  seenTourIds: string[];
  onFirstSeen: (tourId: string) => Promise<void>;
  scopeClassName: string;
};
const props = () => mocks.state.lastProps as DashboardToursProps;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.pathname = "/dashboard";
  mocks.state.lastProps = null;
});

describe("DashboardTour (QKit wrapper)", () => {
  it("registers an orders tour at /dashboard with a lazy matchMedia-resolved steps function", () => {
    render(<DashboardTour toursSeen={{}} />);
    const orders = props().tours.find((t) => t.id === "orders")!;
    expect(orders.route).toBe("/dashboard");
    expect(typeof orders.steps).toBe("function");

    const resolver = orders.steps as () => { element: string }[];
    expect(resolver()).toHaveLength(6); // desktop list (jsdom matchMedia absent)

    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
    try {
      expect(resolver()).toHaveLength(5); // mobile list
    } finally {
      window.matchMedia = original;
    }
  });

  it("registers a booths tour at /dashboard/booths with its own steps", () => {
    render(<DashboardTour toursSeen={{}} />);
    const booths = props().tours.find((t) => t.id === "booths")!;
    expect(booths.route).toBe("/dashboard/booths");
    const steps =
      typeof booths.steps === "function" ? booths.steps() : booths.steps;
    expect(steps).toHaveLength(1);
    expect(steps[0].element).toBe('[data-tour="new-booth"]');
  });

  it("derives seenTourIds from the keys of toursSeen", () => {
    render(
      <DashboardTour toursSeen={{ orders: "2026-01-01T00:00:00.000Z" }} />,
    );
    expect(props().seenTourIds).toEqual(["orders"]);
  });

  it("passes an empty seenTourIds for a vendor who has seen no tours", () => {
    render(<DashboardTour toursSeen={{}} />);
    expect(props().seenTourIds).toEqual([]);
  });

  it("passes the current pathname through unchanged", () => {
    mocks.state.pathname = "/dashboard/booths/abc123";
    render(<DashboardTour toursSeen={{}} />);
    expect(props().pathname).toBe("/dashboard/booths/abc123");
  });

  it("onFirstSeen stamps the tour through markTourSeen", async () => {
    render(<DashboardTour toursSeen={{}} />);
    await props().onFirstSeen("booths");
    expect(mocks.markTourSeen).toHaveBeenCalledWith("booths");
  });

  describe("refreshing the dashboard when the orders tour ends", () => {
    const setTourActive = async (active: boolean) => {
      await act(async () => {
        document.body.classList.toggle("driver-active", active);
        await Promise.resolve();
      });
    };

    it("does not refresh while the tour is running, only after it closes", async () => {
      render(<DashboardTour toursSeen={{}} />);
      await act(async () => {
        await props().onFirstSeen("orders");
      });
      expect(mocks.markTourSeen).toHaveBeenCalledWith("orders");

      await setTourActive(true);
      expect(mocks.refresh).not.toHaveBeenCalled();

      await setTourActive(false);
      expect(mocks.refresh).toHaveBeenCalledTimes(1);
    });

    it("refreshes once when driver.js already added its class before onFirstSeen ran", async () => {
      render(<DashboardTour toursSeen={{}} />);
      document.body.classList.add("driver-active");
      await act(async () => {
        await props().onFirstSeen("orders");
      });
      expect(mocks.refresh).not.toHaveBeenCalled();

      await setTourActive(false);
      expect(mocks.refresh).toHaveBeenCalledTimes(1);
    });

    it("refreshes once when the class is absent at onFirstSeen, then added and removed", async () => {
      render(<DashboardTour toursSeen={{}} />);
      await act(async () => {
        await props().onFirstSeen("orders");
      });
      await setTourActive(true);
      expect(mocks.refresh).not.toHaveBeenCalled();
      await setTourActive(false);
      await setTourActive(true);
      await setTourActive(false);
      expect(mocks.refresh).toHaveBeenCalledTimes(1);
    });

    it("still refreshes without an unhandled rejection when markTourSeen rejects", async () => {
      const unhandled = vi.fn();
      process.on("unhandledRejection", unhandled);
      mocks.markTourSeen.mockImplementationOnce(() =>
        Promise.reject(new Error("stamp failed")),
      );
      render(<DashboardTour toursSeen={{}} />);
      document.body.classList.add("driver-active");
      await act(async () => {
        await props()
          .onFirstSeen("orders")
          .catch(() => undefined);
      });
      await setTourActive(false);
      await new Promise((r) => setTimeout(r, 0));
      process.off("unhandledRejection", unhandled);
      expect(document.body.classList.contains("driver-active")).toBe(false);
      expect(mocks.refresh).toHaveBeenCalledTimes(1);
      expect(unhandled).not.toHaveBeenCalled();
    });

    it("does not refresh for other tours", async () => {
      render(<DashboardTour toursSeen={{}} />);
      await act(async () => {
        await props().onFirstSeen("booths");
      });
      await setTourActive(true);
      await setTourActive(false);
      expect(mocks.refresh).not.toHaveBeenCalled();
    });

    it("stops watching when the wrapper unmounts mid-tour", async () => {
      const { unmount } = render(<DashboardTour toursSeen={{}} />);
      await act(async () => {
        await props().onFirstSeen("orders");
      });
      await setTourActive(true);
      unmount();
      await setTourActive(false);
      expect(mocks.refresh).not.toHaveBeenCalled();
    });
  });

  it("scopeClassName is qkit-tour", () => {
    render(<DashboardTour toursSeen={{}} />);
    expect(props().scopeClassName).toBe("qkit-tour");
  });
});
