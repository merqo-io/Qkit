// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const { toggleBoothActive, placeTestOrder, turnOnBoothPayment, toastError } =
  vi.hoisted(() => ({
    toggleBoothActive: vi.fn(),
    placeTestOrder: vi.fn(),
    turnOnBoothPayment: vi.fn(),
    toastError: vi.fn(),
  }));
vi.mock("../../actions", () => ({ toggleBoothActive }));
vi.mock("./place-test-order", () => ({ placeTestOrder }));
vi.mock("../../turn-on-booth-payment", () => ({ turnOnBoothPayment }));
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));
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
  {
    menuReady = true,
    isActive = true,
    hasOrder = false,
    takesPayment = true,
  }: {
    menuReady?: boolean;
    isActive?: boolean;
    hasOrder?: boolean;
    takesPayment?: boolean;
  } = {},
) {
  return (
    <GoLiveCard
      boothId={props.boothId}
      code={props.code}
      menuReady={menuReady}
      isActive={isActive}
      hasOrder={hasOrder}
      takesPayment={takesPayment}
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
    render(card("missing", { menuReady: false, isActive: false }));
    expect(screen.getAllByLabelText("Not done")).toHaveLength(4);
    expect(screen.queryByLabelText("Done")).toBeNull();
    expect(screen.getByRole("link", { name: "Add items" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Set up payment" }),
    ).toBeInTheDocument();
  });

  it("shows no tick for payment when PayKit did not answer", () => {
    render(card("unknown"));
    expect(screen.getAllByLabelText("Done")).toHaveLength(2);
    expect(screen.getAllByLabelText("Not done")).toHaveLength(1);
    expect(
      screen.getByRole("link", { name: "Check payment in PayKit" }),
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

  it("shows a placeholder, not a link, while PayKit is being asked", () => {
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
      screen.getByText(/Order from your phone to see how it looks/),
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

  it("ticks payment as not needed, with no turn-on nag, when the booth takes no payment", () => {
    render(card("notNeeded", { takesPayment: false }));
    expect(screen.getByText("Payment not needed")).toBeInTheDocument();
    expect(screen.queryByText("Payment set up")).toBeNull();
    expect(screen.getAllByLabelText("Done")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /turn on/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /payment/i })).toBeNull();
    expect(screen.getByText(/The test order is free/)).toBeInTheDocument();
  });

  it("warns that a real payment is needed for the test order when the booth takes payment", () => {
    render(card("ready"));
    expect(screen.getByText(/a real payment is needed/)).toBeInTheDocument();
    expect(screen.queryByText(/The test order is free/)).toBeNull();
  });

  it("ticks the test order step once the booth has an order", () => {
    render(card("ready", { hasOrder: true }));
    expect(screen.getAllByLabelText("Done")).toHaveLength(4);
  });

  it("offers a turn-on beside Payment not needed when PayKit holds details", () => {
    render(card("off", { takesPayment: false }));
    expect(screen.getByText("Payment not needed")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Turn on payments" }),
    ).toBeInTheDocument();
  });

  it("places a free test order in one tap on a free booth", async () => {
    placeTestOrder.mockResolvedValue({ success: true, orderNumber: "A1" });
    render(card("notNeeded", { takesPayment: false }));
    fireEvent.click(
      screen.getByRole("button", { name: "Place a free test order" }),
    );
    await waitFor(() => expect(placeTestOrder).toHaveBeenCalledWith("b-1"));
  });

  it("toasts the error when the test order fails", async () => {
    placeTestOrder.mockResolvedValue({ success: false, error: "Nope" });
    render(card("notNeeded", { takesPayment: false }));
    fireEvent.click(
      screen.getByRole("button", { name: "Place a free test order" }),
    );
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Nope"));
  });

  it("hides the test order button on a booth that takes payment", () => {
    render(card("ready"));
    expect(
      screen.queryByRole("button", { name: "Place a free test order" }),
    ).toBeNull();
  });

  it("hides the test order button once the booth already has an order", () => {
    render(card("notNeeded", { takesPayment: false, hasOrder: true }));
    expect(
      screen.queryByRole("button", { name: "Place a free test order" }),
    ).toBeNull();
  });
});
