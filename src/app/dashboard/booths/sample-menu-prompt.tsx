"use client";

import { Button } from "@merqo/ui/primitives";
import { toast } from "sonner";

import { useAsyncAction } from "@/hooks/use-async-action";
import type { MenuItemFormInput } from "@/lib/schemas";
import { MENU_CONFLICT_ERROR } from "./menu-conflict";
import { seedSampleMenu } from "./seed-sample-menu";

interface Props {
  boothId: string;
  // Read at tap time: saves made since the page loaded move the revision on.
  getRevision: () => number;
  disabled?: boolean;
  onAdded: (items: MenuItemFormInput[], revision: number) => void;
  onConflict: () => void;
}

/**
 * The empty-menu shortcut: one tap adds three editable drinks so a new vendor
 * has something to order from within a minute. It is never applied silently,
 * so sample items can't reach customers without the vendor choosing them.
 */
export function SampleMenuPrompt({
  boothId,
  getRevision,
  disabled = false,
  onAdded,
  onConflict,
}: Props) {
  const { pending, run } = useAsyncAction("Could not add the sample menu");

  function onTap() {
    void run(async () => {
      const result = await seedSampleMenu(boothId, getRevision());
      if (!result.success) {
        if (result.error === MENU_CONFLICT_ERROR) onConflict();
        else toast.error(result.error);
        return;
      }
      onAdded(result.items, result.revision);
    });
  }

  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card px-6 py-6 text-center">
      <Button
        type="button"
        size="lg"
        className="h-12 w-full rounded-xl text-base font-semibold sm:w-auto"
        disabled={disabled || pending}
        onClick={onTap}
      >
        {pending ? "Adding…" : "Start with a sample menu"}
      </Button>
      <p className="text-sm text-muted-foreground">
        Three sample items (drinks) to start. Rename them, change prices, or
        delete them.
      </p>
    </div>
  );
}
