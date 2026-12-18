"use client";

import { useCallback, useEffect, useRef } from "react";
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

const TOUR_ACTIVE_CLASS = "driver-active";

const TOURS: TourDefinition[] = [
  {
    id: "orders" satisfies TourId,
    route: "/dashboard",
    steps: resolveOrdersSteps,
  },
  {
    id: "booths" satisfies TourId,
    route: "/dashboard/booths",
    steps: boothsTourSteps,
  },
];

/**
 * qkit's wiring for `@merqo/ui`'s `DashboardTours`: supplies this kit's own
 * per-page tour content and mark-seen action, while the tour mechanism
 * itself (driver.js lifecycle, floating replay button, popover styling,
 * route-to-tour matching) is fully owned by the shared components.
 */
export function DashboardTour({ toursSeen }: { toursSeen: ToursSeen }) {
  const pathname = usePathname();
  const router = useRouter();
  const stopWatching = useRef<(() => void) | null>(null);

  useEffect(() => () => stopWatching.current?.(), []);

  // @merqo/ui stamps "seen" when the tour STARTS and exposes no end callback,
  // so refreshing there would show the setup checklist mid-tour. driver.js
  // keeps `driver-active` on <body> for exactly the tour's lifetime; the
  // refresh waits for that class to disappear, even if it was already set
  // by the time this callback runs.
  const onFirstSeen = useCallback(
    async (tourId: string) => {
      const stamped = markTourSeen(tourId);
      if (tourId === ("orders" satisfies TourId)) {
        stopWatching.current?.();
        let wasActive = document.body.classList.contains(TOUR_ACTIVE_CLASS);
        const observer = new MutationObserver(() => {
          const active = document.body.classList.contains(TOUR_ACTIVE_CLASS);
          if (active) {
            wasActive = true;
            return;
          }
          if (!wasActive) return;
          observer.disconnect();
          stopWatching.current = null;
          void stamped.catch(() => undefined).then(() => router.refresh());
        });
        observer.observe(document.body, {
          attributes: true,
          attributeFilter: ["class"],
        });
        stopWatching.current = () => observer.disconnect();
      }
      await stamped;
    },
    [router],
  );

  return (
    <DashboardTours
      tours={TOURS}
      pathname={pathname}
      seenTourIds={Object.keys(toursSeen)}
      onFirstSeen={onFirstSeen}
      scopeClassName="qkit-tour"
    />
  );
}
