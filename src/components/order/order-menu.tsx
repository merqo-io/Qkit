"use client";

import { useEffect, useRef } from "react";
import { cn } from "@merqo/ui/primitives";

import { MediaImage } from "@/components/widgets/media-image";
import { groupByCategory } from "@/lib/menu-sections";
import { useActiveSection } from "@/lib/use-active-section";
import type { MenuItem } from "@/lib/types";

interface Props {
  sections: ReturnType<typeof groupByCategory>;
  menuItems: MenuItem[];
  renderItemCard: (item: MenuItem) => React.ReactNode;
}

const sectionDomId = (id: string) => `section-${id}`;

/** On a phone the tabs are a bar over the top of the menu, so a section is
 * current once it passes under them; as a side rail they cover nothing. */
function tabsLine(nav: HTMLElement | null): number {
  if (!nav) return 24;
  const rail = getComputedStyle(nav).flexDirection === "column";
  return (rail ? 0 : nav.getBoundingClientRect().bottom) + 24;
}

const TRACKING = { line: tabsLine, holdJumps: true, endPicksLast: true };

/** Scrolls the tab row itself, never the page, to centre the current tab. A
 * position is always given, so it also replaces a scroll still under way. */
function revealTab(nav: HTMLElement, tab: HTMLElement) {
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  nav.scrollTo?.({
    left: tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2,
    top: tab.offsetTop - (nav.clientHeight - tab.offsetHeight) / 2,
    behavior: still ? "auto" : "smooth",
  });
}

export function OrderMenu({ sections, menuItems, renderItemCard }: Props) {
  const grouped = sections.length > 1;
  const navRef = useRef<HTMLElement>(null);
  const [activeId, select] = useActiveSection(
    sections.map((s) => s.id),
    sectionDomId,
    navRef,
    { ...TRACKING, enabled: grouped },
  );
  useEffect(() => {
    const nav = navRef.current;
    const tab = nav?.querySelector<HTMLElement>('[aria-current="true"]');
    if (nav && tab) revealTab(nav, tab);
  }, [activeId]);
  return grouped ? (
    // On a phone the sections are a row of chips pinned above the menu,
    // so the items keep the full width; from md up they are a side rail.
    <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-6">
      <nav
        ref={navRef}
        aria-label="Menu sections"
        className="sticky top-0 z-10 -mx-5 flex gap-2 overflow-x-auto bg-background px-5 py-2 text-base md:top-4 md:mx-0 md:max-h-[calc(100dvh-2rem)] md:w-40 md:shrink-0 md:flex-col md:gap-1.5 md:self-start md:overflow-x-visible md:overflow-y-auto md:bg-transparent md:p-0"
      >
        {sections.map((s) => {
          const thumb = s.items.find((it) => it.image_url)?.image_url;
          return (
            <a
              key={s.id}
              href={`#${sectionDomId(s.id)}`}
              aria-current={s.id === activeId ? "true" : undefined}
              onClick={() => select(s.id)}
              className={cn(
                "flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 md:rounded-lg md:p-2",
                s.id === activeId
                  ? "border-primary bg-primary font-semibold text-primary-foreground"
                  : "border-border bg-card font-medium text-muted-foreground md:bg-transparent",
              )}
            >
              {thumb && (
                <div className="relative hidden size-9 shrink-0 overflow-hidden rounded-md border border-border md:block">
                  <MediaImage
                    src={thumb}
                    alt=""
                    fill
                    sizes="3rem"
                    className="object-cover"
                  />
                </div>
              )}
              <span className="whitespace-nowrap md:line-clamp-1 md:whitespace-normal">
                {s.label}
              </span>
            </a>
          );
        })}
      </nav>
      <div className="min-w-0 flex-1 space-y-8">
        {sections.map((s) => (
          <section
            key={s.id}
            id={sectionDomId(s.id)}
            className="scroll-mt-20 md:scroll-mt-4"
          >
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              {s.label}
            </h2>
            <div className="space-y-2.5">{s.items.map(renderItemCard)}</div>
          </section>
        ))}
      </div>
    </div>
  ) : (
    <section>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        Menu
      </h2>
      <div className="space-y-2.5">{menuItems.map(renderItemCard)}</div>
    </section>
  );
}
