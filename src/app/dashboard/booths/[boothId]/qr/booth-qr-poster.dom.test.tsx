// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../../actions", () => ({ regenerateShortCode: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { BoothQrPoster } from "./booth-qr-poster";

const props = {
  boothId: "b-1",
  name: "Kopi Cart",
  isActive: true,
  overLimit: false,
  maxBooths: 1,
  code: "abc123",
};

describe("BoothQrPoster", () => {
  it("warns on screen only that an active over-limit booth cannot take orders", () => {
    render(<BoothQrPoster {...props} overLimit />);
    const warning = screen.getByRole("alert");
    expect(warning).toHaveTextContent(/over your plan's limit/);
    expect(warning).toHaveClass("print:hidden");
    expect(warning).toHaveTextContent(/serves 1 live booth at a time/);
    expect(warning).not.toHaveTextContent(/upgrade/i);
  });

  it("shows no warning for a booth that serves", () => {
    render(<BoothQrPoster {...props} />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/paused/)).toBeNull();
  });

  it("keeps the paused warning for a booth the vendor paused", () => {
    render(<BoothQrPoster {...props} isActive={false} />);
    expect(screen.getByText(/This booth is paused/)).toBeInTheDocument();
  });

  it("frames the code in white with room for the 4-module quiet zone", () => {
    const { container } = render(<BoothQrPoster {...props} />);
    const svg = container.querySelector("svg[viewBox]:not(.lucide)");
    expect(svg?.parentElement).toHaveClass("bg-white", "p-11");
  });

  it("draws the downloaded PNG with a margin of at least 4 modules", async () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillRect: vi.fn(),
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
      () => {},
    );
    vi.stubGlobal(
      "Image",
      class {
        onload: (() => void) | null = null;
        set src(_: string) {
          this.onload?.();
        }
      },
    );
    const { container } = render(<BoothQrPoster {...props} />);
    const modules = Number(
      container
        .querySelector("svg[viewBox]:not(.lucide)")
        ?.getAttribute("viewBox")
        ?.split(" ")[2],
    );

    fireEvent.click(screen.getByRole("button", { name: /png/i }));

    const [, x, y, width, height] = drawImage.mock.calls[0];
    expect(x).toBe(y);
    expect(width).toBe(height);
    expect(x).toBeGreaterThanOrEqual((width / modules) * 4);
    expect(Number.isInteger(x)).toBe(true);
    expect(1024 - (x * 2 + width)).toBeLessThanOrEqual(1);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});

describe("BoothQrPoster arrival poster", () => {
  const ARRIVAL = { name: "Arrival poster" };

  it("is not offered unless the booth confirms arrival by scan", () => {
    render(<BoothQrPoster {...props} />);
    expect(screen.queryByRole("button", ARRIVAL)).toBeNull();
    expect(screen.queryByText("Scan when you arrive")).toBeNull();
  });

  it("swaps in a poster told apart from the ordering one", () => {
    render(<BoothQrPoster {...props} arrivalPoster />);
    expect(screen.getByText("Scan to order")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", ARRIVAL));
    expect(screen.getByText("Scan when you arrive")).toBeInTheDocument();
    expect(screen.queryByText("Scan to order")).toBeNull();
    expect(screen.getByText(/\/order\/b-1\/arrive$/)).toBeInTheDocument();
    // Regenerating only changes the ordering code.
    expect(screen.queryByRole("button", { name: /regenerate/i })).toBeNull();
  });
});
