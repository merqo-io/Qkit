"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

/** How long the page must be still before a jump counts as finished. */
const JUMP_SETTLE_MS = 200;

export interface ActiveSectionOptions {
  /** False where there is nothing to track, such as a single section. */
  enabled: boolean;
  /** The height, from the top of the window, a heading must pass to be current. */
  line?: (bar: HTMLElement | null) => number;
  /** Keep a jumped-to section current until the scroll it starts has ended. */
  holdJumps?: boolean;
  /** At the very bottom of the page the last section is current, since a short
   * one can never reach the line. */
  endPicksLast?: boolean;
}

function belowBar(bar: HTMLElement | null): number {
  return (bar?.getBoundingClientRect().bottom ?? 0) + 16;
}

function atPageEnd(): boolean {
  const height = document.documentElement.scrollHeight;
  return (
    window.scrollY > 0 && window.innerHeight + window.scrollY >= height - 2
  );
}

/** Tracks which section heading sits at the top of the menu as the nearest
 * scroller moves. Scroll events do not bubble, so the capture listener works
 * for whichever element (dialog or pane) scrolls at the current breakpoint. */
export function useActiveSection(
  ids: string[],
  headingId: (id: string) => string,
  barRef: RefObject<HTMLElement | null>,
  options: ActiveSectionOptions,
) {
  const [activeId, setActiveId] = useState("");
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = ids.join("|");
  const {
    enabled,
    line = belowBar,
    holdJumps = false,
    endPicksLast = false,
  } = options;

  const release = useCallback(() => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  }, []);
  const restartHold = useCallback(() => {
    release();
    hold.current = setTimeout(release, JUMP_SETTLE_MS);
  }, [release]);

  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const limit = line(barRef.current);
      let current = ids[0] ?? "";
      for (const id of ids) {
        const top = document
          .getElementById(headingId(id))
          ?.getBoundingClientRect().top;
        if (top !== undefined && top <= limit) current = id;
      }
      if (endPicksLast && atPageEnd()) current = ids[ids.length - 1] ?? current;
      setActiveId(current);
    };
    const onScroll = () => {
      // The sections passed on the way to a jump target must not light up.
      if (hold.current) restartHold();
      else if (!frame) frame = requestAnimationFrame(update);
    };
    // A finger or wheel takes the scroll back from the jump.
    const takeOver = ["touchstart", "wheel"] as const;
    update();
    document.addEventListener("scroll", onScroll, true);
    for (const type of takeOver)
      document.addEventListener(type, release, { passive: true });
    return () => {
      document.removeEventListener("scroll", onScroll, true);
      for (const type of takeOver) document.removeEventListener(type, release);
      release();
      if (frame) cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ids is covered by its joined key
  }, [key, enabled]);

  const select = useCallback(
    (id: string) => {
      setActiveId(id);
      if (holdJumps) restartHold();
    },
    [holdJumps, restartHold],
  );
  return [activeId || ids[0] || "", select] as const;
}
