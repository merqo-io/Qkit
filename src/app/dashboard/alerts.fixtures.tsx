import { Fragment } from "react";
import { render, renderHook, type RenderOptions } from "@testing-library/react";
import { DEFAULT_BOARD_SETTINGS } from "@/lib/types";
import { NewOrderAlertsProvider } from "./new-order-alerts-provider";

// No booths, so the provider never subscribes by itself: for tests of what the
// board feeds it.
export function AlertsWrapper({ children }: { children: React.ReactNode }) {
  return (
    <NewOrderAlertsProvider booths={[]} boardSettings={DEFAULT_BOARD_SETTINGS}>
      {children}
    </NewOrderAlertsProvider>
  );
}

// A test's own wrapper goes inside the provider rather than replacing it.
export const renderWithAlerts = (
  ui: React.ReactElement,
  { wrapper: Inner = Fragment, ...options }: RenderOptions = {},
) =>
  render(ui, {
    ...options,
    wrapper: ({ children }) => (
      <AlertsWrapper>
        <Inner>{children}</Inner>
      </AlertsWrapper>
    ),
  });

export const renderHookWithAlerts = <T,>(hook: () => T) =>
  renderHook(hook, { wrapper: AlertsWrapper });
