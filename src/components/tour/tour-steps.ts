// Pure step config for the dashboard onboarding tour. No driver.js import here
// so it stays node-unit-testable; the controller maps these to driver's Config.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OrderStatusBadge } from "../board/order-status-badge";

export type TourStep = {
  /** CSS selector for the element to spotlight. */
  element: string;
  title: string;
  description: string;
};

const sel = (tour: string) => `[data-tour="${tour}"]`;

// Renders the real badge, not a hand-copied color, so the example can't drift.
const examplePreparingBadge = renderToStaticMarkup(
  createElement(OrderStatusBadge, { status: "preparing" }),
);

const guideLink = renderToStaticMarkup(
  createElement("a", { href: "/dashboard/help" }, "user guide"),
);

// Desktop: nav links are visible, so we can spotlight each landmark.
const DESKTOP: TourStep[] = [
  {
    element: sel("order-board"),
    title: "Your live order board",
    description:
      "Orders land here the moment a customer taps Order, no refresh needed. Tap Start now to accept one, Mark Ready when it's done, and Mark Picked Up once they collect it. If a customer pays you first, tap Review payment to confirm it in PayKit." +
      `<div class="tour-example"><div class="tour-example-label">Example order</div><div class="tour-example-row" style="margin-top:0.35rem"><strong>No. 118 &middot; Oat Flat White &times;2</strong>${examplePreparingBadge}</div></div>`,
  },
  {
    element: sel("order-board"),
    title: "Two more things worth knowing",
    description:
      "Need to jump someone to the front? Tap the bump icon on their card. And don't worry about forgetting a ready order: one you don't clear yourself auto-completes after your configured timeout, which you can tune from Settings, so the board never clutters up.",
  },
  {
    element: sel("new-order"),
    title: "Customer walks up to you in person?",
    description:
      "Tap New order to log it yourself, right from the board. No QR code needed for a face-to-face order.",
  },
  {
    element: sel("nav-insights"),
    title: "Insights",
    description:
      "Track your sales, how fast you're serving, and look back at past orders once they start rolling in.",
  },
  {
    element: sel("nav-plan"),
    title: "Plan",
    description:
      "Free covers the basics. Change plan from your merqo account whenever you're ready for more.",
  },
  {
    element: sel("tour-replay"),
    title: "Replay anytime",
    description:
      "Tap here to run this tour again whenever you like. The setup checklist at the top of your order board shows what is left to go live. Stuck on anything? The " +
      guideLink +
      " has step-by-step answers.",
  },
];

// Mobile: nav is collapsed behind the hamburger, so spotlight that instead of
// the hidden links (driver can't highlight an off-screen element). The
// "New order" button isn't nav-collapsed on mobile (only its text label
// shortens), so it keeps its own real anchor here too.
const MOBILE: TourStep[] = [
  DESKTOP[0],
  DESKTOP[1],
  DESKTOP[2],
  {
    element: sel("nav-menu"),
    title: "Your sections",
    description: "Your Booths, Insights, and Plan all live in here.",
  },
  DESKTOP[DESKTOP.length - 1],
];

/** The orders-board tour's steps for the current layout. */
export function ordersTourSteps(isMobile: boolean): TourStep[] {
  return isMobile ? MOBILE : DESKTOP;
}

// Both variants anchor on "New booth": it is the sole always-present element
// (a Free vendor at their booth cap sees "Your plan includes 1 booth" with the
// same anchor), and driver.js can't spotlight an element missing from the DOM.
// Only the copy changes once onboarding has already created a booth.
const BOOTHS: TourStep[] = [
  {
    element: sel("new-booth"),
    title: "Start here",
    description:
      "Tap New booth to create your stall. The setup checklist at the top of your order board shows what is left and links to the next step.",
  },
];

const BOOTHS_WITH_BOOTH: TourStep[] = [
  {
    element: sel("new-booth"),
    title: "Your stall is ready",
    description:
      "Your booth is set up. Open it to see its QR code, and use the setup checklist at the top of your order board to finish going live.",
  },
];

/** The booths-page tour's steps. */
export function boothsTourSteps({
  hasBooth = false,
}: { hasBooth?: boolean } = {}): TourStep[] {
  return hasBooth ? BOOTHS_WITH_BOOTH : BOOTHS;
}
