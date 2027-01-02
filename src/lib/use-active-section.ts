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

/** `line` is the height a heading must pass to be current, and `holdJumps`
 * keeps a jumped-to section current until its scroll ends. `endPicksLast` picks
 * the last section at the page's end, which a short one needs. */
export interface ActiveSectionOptions {
  enabled: boolean;
  line?: (bar: HTMLElement | null) => number;
  holdJumps?: boolean;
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

/** Tracks the section heading at the top of the menu, for whichever element
 * scrolls, since a capture listener hears them all. A held jump ignores the
 * sections it passes until the scroll settles or a finger or wheel takes over. */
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
  const latest = useRef({ ids, headingId, line, endPicksLast });
  useEffect(() => {
    latest.current = { ids, headingId, line, endPicksLast };
  });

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
      const now = latest.current;
      const limit = now.line(barRef.current);
      let current = now.ids[0] ?? "";
      for (const id of now.ids) {
        const heading = document.getElementById(now.headingId(id));
        const top = heading?.getBoundingClientRect().top;
        if (top !== undefined && top <= limit) current = id;
      }
      if (now.endPicksLast && atPageEnd())
        current = now.ids[now.ids.length - 1] ?? current;
      setActiveId(current);
    };
    const onScroll = () => {
      if (hold.current) restartHold();
      else if (!frame) frame = requestAnimationFrame(update);
    };
    const takeOver = ["touchstart", "wheel"] as const;
    update();
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    for (const type of takeOver)
      document.addEventListener(type, release, { passive: true });
    return () => {
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
      for (const type of takeOver) document.removeEventListener(type, release);
      release();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [key, enabled, barRef, release, restartHold]);

  const select = useCallback(
    (id: string) => {
      setActiveId(id);
      if (holdJumps) restartHold();
    },
    [holdJumps, restartHold],
  );
  return [activeId || ids[0] || "", select] as const;
}
