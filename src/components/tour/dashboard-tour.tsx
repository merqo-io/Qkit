"use client";

import { useCallback, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { DashboardTours, type TourDefinition } from "@merqo/ui";
import { ordersTourSteps, boothsTourSteps } from "./tour-steps";
import { markTourSeen } from "@/app/dashboard/tour-actions";
import type { TourId } from "@/lib/tour-ids";
import type { ToursSeen } from "@/lib/types";

// Matches Tailwind's `sm` breakpoint: below 640px the nav links collapse
// behind the burger, so the mobile step list spotlights that instead.
// Resolved lazily (only at tour-start time, per @merqo/ui's `steps` contract)
// rather than during render, so this stays SSR-safe.
function resolveOrdersSteps() {
  const isMobile =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 639px)").matches;
  return ordersTourSteps(isMobile);
}

function buildTours(hasBooth: boolean): TourDefinition[] {
  return [
    {
      id: "orders" satisfies TourId,
      route: "/dashboard",
      steps: resolveOrdersSteps,
    },
    {
      id: "booths" satisfies TourId,
      route: "/dashboard/booths",
      steps: () => boothsTourSteps({ hasBooth }),
    },
  ];
}

/**
 * qkit's wiring for `@merqo/ui`'s `DashboardTours`: supplies this kit's own
 * per-page tour content and mark-seen action, while the tour mechanism
 * itself (driver.js lifecycle, floating replay button, popover styling,
 * route-to-tour matching) is fully owned by the shared components.
 */
export function DashboardTour({
  toursSeen,
  hasBooth,
}: {
  toursSeen: ToursSeen;
  hasBooth: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const ordersStamped = useRef<Promise<void> | null>(null);

  const onFirstSeen = useCallback(async (tourId: string) => {
    const stamped = markTourSeen(tourId);
    if (tourId === ("orders" satisfies TourId)) ordersStamped.current = stamped;
    await stamped;
  }, []);

  // @merqo/ui stamps "seen" when the tour STARTS, so refreshing there would
  // show the setup checklist mid-tour. The refresh waits for the tour to end
  // and for the stamp to settle, so the refetch sees the stamped value.
  const onDestroyed = useCallback(
    (tourId: string) => {
      if (tourId !== ("orders" satisfies TourId)) return;
      const stamped = ordersStamped.current ?? Promise.resolve();
      ordersStamped.current = null;
      void stamped.catch(() => undefined).then(() => router.refresh());
    },
    [router],
  );

  return (
    <DashboardTours
      tours={buildTours(hasBooth)}
      pathname={pathname}
      seenTourIds={Object.keys(toursSeen)}
      onFirstSeen={onFirstSeen}
      onDestroyed={onDestroyed}
      scopeClassName="qkit-tour"
    />
  );
}
