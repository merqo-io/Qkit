// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const { toggleBoothActive, turnOnBoothPayment } = vi.hoisted(() => ({
  toggleBoothActive: vi.fn(),
  turnOnBoothPayment: vi.fn(),
}));
vi.mock("../../actions", () => ({ toggleBoothActive }));
vi.mock("../../turn-on-booth-payment", () => ({ turnOnBoothPayment }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
import { GoLiveCard, PaymentRow, type PaymentStep } from "./go-live-card";

const props = {
  boothId: "b-1",
  code: "abc123",
  menuReady: true,
  isActive: true,
  paymentUrl:
    "https://paykit.example/dashboard/config?return_to=http%3A%2F%2Flocalhost%3A3000%2Fdashboard%2Fbooths%2Fb-1%2Fqr",
};

function card(
  payment: PaymentStep,
  menuReady = true,
  isActive = true,
  hasOrder = false,
) {
  return (
    <GoLiveCard
      boothId={props.boothId}
      code={props.code}
      menuReady={menuReady}
      isActive={isActive}
      hasOrder={hasOrder}
      paymentRow={
        <PaymentRow
          boothId={props.boothId}
          payment={payment}
          paymentUrl={props.paymentUrl}
        />
      }
    />
  );
}

describe("GoLiveCard", () => {
  it("ticks every step when the menu, payment and booth are ready", () => {
    render(card("ready"));
    expect(screen.getAllByLabelText("Done")).toHaveLength(3);
    expect(screen.getAllByLabelText("Not done")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Edit menu" })).toHaveAttribute(
      "href",
      "/dashboard/booths/b-1/menu",
    );
    expect(
      screen.getByRole("link", { name: "Change payment" }),
    ).toHaveAttribute("href", props.paymentUrl);
  });

  it("leaves the steps unticked when nothing is set up", () => {
    render(card("missing", false, false));
    expect(screen.getAllByLabelText("Not done")).toHaveLength(4);
    expect(screen.queryByLabelText("Done")).toBeNull();
    expect(screen.getByRole("link", { name: "Add items" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Set up payment" }),
    ).toBeInTheDocument();
  });

  it("shows no tick for payment when paykit did not answer", () => {
    render(card("unknown"));
    expect(screen.getAllByLabelText("Done")).toHaveLength(2);
    expect(screen.getAllByLabelText("Not done")).toHaveLength(1);
    expect(
      screen.getByRole("link", { name: "Check payment in paykit" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Set up payment" })).toBeNull();
  });

  it("opens the payment link in the same tab with the way back encoded", () => {
    render(card("missing"));
    const link = screen.getByRole("link", { name: "Set up payment" });
    expect(link).toHaveAttribute("href", props.paymentUrl);
    expect(link.getAttribute("href")).toContain(
      "return_to=http%3A%2F%2Flocalhost%3A3000%2Fdashboard%2Fbooths%2Fb-1%2Fqr",
    );
    expect(link).not.toHaveAttribute("target");
    expect(link).not.toHaveAttribute("rel");
  });

  it("shows a placeholder, not a link, while paykit is being asked", () => {
    render(card("checking"));
    expect(screen.getByText("Checking payment...")).toBeInTheDocument();
    expect(screen.getAllByLabelText("Not done")).toHaveLength(1);
    expect(screen.queryByRole("link", { name: /payment/i })).toBeNull();
  });

  it("opens the customer page in a new tab and links to the board", () => {
    render(card("ready"));
    const order = screen.getByRole("link", { name: "Open my booth page" });
    expect(order).toHaveAttribute("href", "/o/abc123");
    expect(order).toHaveAttribute("target", "_blank");
    expect(
      screen.getByText(/Order from your phone, then watch it land/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to board" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });

  it("shows no Open for orders button when the booth is live", () => {
    render(card("ready"));

    expect(
      screen.queryByRole("button", { name: "Open for orders" }),
    ).not.toBeInTheDocument();
  });

  it("offers Open for orders on a paused booth and activates through the shared action", async () => {
    toggleBoothActive.mockResolvedValue({ success: true });
    render(
      <GoLiveCard
        boothId={props.boothId}
        code={props.code}
        menuReady
        isActive={false}
        paymentRow={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open for orders" }));

    await waitFor(() =>
      expect(toggleBoothActive).toHaveBeenCalledWith("b-1", true),
    );
  });

  it("leaves payment unticked and offers Turn on payments when details are on file but the switch is off", async () => {
    turnOnBoothPayment.mockResolvedValue({ success: true });
    render(card("off"));

    expect(screen.getAllByLabelText("Done")).toHaveLength(2);
    expect(screen.getAllByLabelText("Not done")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Turn on payments" }));

    await waitFor(() => expect(turnOnBoothPayment).toHaveBeenCalledWith("b-1"));
  });

  it("ticks the test order step once the booth has an order", () => {
    render(card("ready", true, true, true));
    expect(screen.getAllByLabelText("Done")).toHaveLength(4);
  });
});
