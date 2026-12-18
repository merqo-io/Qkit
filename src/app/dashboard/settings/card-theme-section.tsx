"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Lock, Palette } from "lucide-react";
import { ChoiceTile } from "@merqo/ui";
import { cn } from "@merqo/ui/primitives";

import { Section } from "@/components/widgets/ticket-section";
import {
  CARD_THEMES,
  CARD_THEME_LABELS,
  type CardTheme,
} from "@/lib/card-theme";
import { ROOT_CLASS } from "@/components/board/order-card";
import { updateCardTheme } from "./actions";

const THEME_HELP: Record<CardTheme, string> = {
  clean: "Plain card with a border. Free.",
  ticket: "Notched ticket with a tear line.",
  receipt: "Till slip with a zigzag edge.",
};

// Carries the same data-card-theme and data-card-part hooks as the real order
// card, so the skins in globals.css draw the notch, tear line and zigzag here
// exactly as on the board. The number is a div, not an h3, because the skins
// size h3 for a full card.
function ThemePreview({ theme }: { theme: CardTheme }) {
  return (
    <div
      aria-hidden="true"
      data-card-theme={theme}
      data-testid={`card-preview-${theme}`}
      className={cn("flex w-full flex-col", ROOT_CLASS[theme])}
    >
      <div data-card-part="top" className="space-y-1.5 bg-card px-3 pt-2.5">
        <div className="text-lg font-bold leading-none">042</div>
        <div className="h-1.5 w-3/4 rounded-full bg-muted-foreground/30" />
        <div data-card-divider className="border-t border-border" />
      </div>
      <div data-card-part="bottom" className="space-y-1.5 bg-card px-3 pb-2.5">
        <div className="h-1.5 w-full rounded-full bg-muted-foreground/30" />
        <div className="h-1.5 w-1/2 rounded-full bg-muted-foreground/30" />
      </div>
    </div>
  );
}

export function CardThemeSection({
  initial,
  entitled,
}: {
  initial: CardTheme;
  entitled: boolean;
}) {
  const [theme, setTheme] = useState<CardTheme>(initial);
  const [saving, setSaving] = useState(false);

  async function choose(next: CardTheme) {
    if (next === theme || saving) return;
    if (next !== "clean" && !entitled) return;
    const previous = theme;
    setTheme(next);
    setSaving(true);
    const result = await updateCardTheme(next);
    setSaving(false);
    if (!result.success) {
      setTheme(previous);
      toast.error(result.error);
      return;
    }
    toast.success("Card style saved");
  }

  return (
    <Section
      icon={<Palette className="size-5" aria-hidden="true" />}
      title="Order card style"
      description="How each order looks on your board. Only the look changes, the buttons stay where they are."
    >
      <div
        role="radiogroup"
        aria-label="Order card style"
        className="grid gap-2 sm:grid-cols-3"
      >
        {CARD_THEMES.map((id) => {
          const locked = id !== "clean" && !entitled;
          return (
            // The group is a radiogroup, so the tile carries role and
            // aria-checked itself; leaving `selected` unset keeps ChoiceTile
            // from adding the aria-pressed that a radio must not have.
            <ChoiceTile
              key={id}
              role="radio"
              aria-checked={theme === id}
              aria-disabled={locked || saving}
              onClick={() => choose(id)}
              className={cn(
                "min-h-11 items-stretch gap-2 rounded-lg px-3 py-2.5",
                theme === id && "border-primary bg-card ring-1 ring-primary",
                locked && "cursor-not-allowed text-muted-foreground",
              )}
            >
              <ThemePreview theme={id} />
              <span className="flex flex-col items-start gap-0.5">
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  {CARD_THEME_LABELS[id]}
                  {locked && <Lock className="size-3.5" aria-label="Locked" />}
                </span>
                <span className="text-xs text-muted-foreground">
                  {THEME_HELP[id]}
                </span>
              </span>
            </ChoiceTile>
          );
        })}
      </div>
      {!entitled && theme !== "clean" && (
        <p className="mt-3 text-sm text-muted-foreground">
          {CARD_THEME_LABELS[theme]} is saved but paused. Your board shows Clean
          until you upgrade again.
        </p>
      )}
      {!entitled && (
        <p className="mt-3 text-sm text-muted-foreground">
          Ticket and Receipt come with the Qkit plan or a running Event Pass.{" "}
          <Link
            href="/dashboard/plan"
            className="inline-flex min-h-11 items-center underline"
          >
            See plans
          </Link>
        </p>
      )}
    </Section>
  );
}
