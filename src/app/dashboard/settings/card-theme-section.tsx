"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Lock, Palette } from "lucide-react";
import { cn } from "@merqo/ui/primitives";

import { Section } from "@/components/widgets/ticket-section";
import {
  CARD_THEMES,
  CARD_THEME_LABELS,
  type CardTheme,
} from "@/lib/card-theme";
import { updateCardTheme } from "./actions";

const THEME_HELP: Record<CardTheme, string> = {
  clean: "Plain card with a border. Free.",
  ticket: "Notched ticket with a tear line.",
  receipt: "Till slip with a zigzag edge.",
};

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
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={theme === id}
              aria-disabled={locked || saving}
              onClick={() => choose(id)}
              className={cn(
                "flex min-h-11 flex-col items-start gap-0.5 rounded-lg border border-border bg-card px-3 py-2.5 text-left",
                theme === id && "border-primary ring-1 ring-primary",
                locked && "cursor-not-allowed text-muted-foreground",
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {CARD_THEME_LABELS[id]}
                {locked && <Lock className="size-3.5" aria-label="Locked" />}
              </span>
              <span className="text-xs text-muted-foreground">
                {THEME_HELP[id]}
              </span>
            </button>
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
