"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Check, ChevronDown, Circle, X } from "lucide-react";
import { Button, cn } from "@merqo/ui/primitives";

import { Hint } from "@/components/widgets/hint";
import {
  NO_FLAGS,
  deriveChecklist,
  type ChecklistBooth,
  type ChecklistFlags,
  type ChecklistItem,
} from "@/lib/setup-checklist";
import {
  readChecklistHidden,
  readSetupFlag,
  readTvOpened,
  subscribeSetupStorage,
  writeChecklistHidden,
  writeSetupFlag,
} from "@/lib/setup-checklist-storage";

const TOUCH = "[@media(pointer:coarse)]:min-h-11";

interface Snapshot {
  hidden: boolean;
  flags: ChecklistFlags;
}

function readSnapshot(boothId: string | null): Snapshot {
  return {
    hidden: readChecklistHidden(),
    flags: boothId
      ? {
          paymentSkipped: readSetupFlag("payment-skipped", boothId),
          qrViewed: readSetupFlag("qr-viewed", boothId),
          tvOpened: readTvOpened(),
        }
      : NO_FLAGS,
  };
}

/**
 * The browser-only facts as a string so useSyncExternalStore can compare
 * snapshots by value. The server snapshot is null, which renders nothing, so
 * the first client render matches the server one.
 */
function useStoredSetup(boothId: string | null): Snapshot | null {
  const raw = useSyncExternalStore(
    subscribeSetupStorage,
    () => JSON.stringify(readSnapshot(boothId)),
    () => null,
  );
  return raw === null ? null : (JSON.parse(raw) as Snapshot);
}

function StepAction({ item }: { item: ChecklistItem }) {
  if (!item.href) return null;
  return (
    <Button
      asChild
      size="sm"
      className={cn("w-full rounded-lg sm:w-auto", TOUCH)}
    >
      <Link href={item.href}>{item.label}</Link>
    </Button>
  );
}

function SkipPayment({ onSkip }: { onSkip: () => void }) {
  return (
    <span className="inline-flex items-center">
      <button
        type="button"
        className={cn(
          "inline-flex items-center rounded-sm text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          TOUCH,
        )}
        onClick={onSkip}
      >
        Skip, pay at the counter
      </button>
      <Hint label="About skipping payment">
        Customers can still order, but they cannot pay through QKit. You collect
        payment in person. You can set up payment later from the booth page.
      </Hint>
    </span>
  );
}

function ItemRow({
  item,
  onSkipPayment,
}: {
  item: ChecklistItem;
  onSkipPayment: () => void;
}) {
  const Icon = item.done ? Check : Circle;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
      <Icon
        aria-hidden
        className={cn(
          "size-4 shrink-0",
          item.done ? "text-success" : "text-muted-foreground",
        )}
      />
      <span className="sr-only">{item.done ? "Done:" : "To do:"}</span>
      {item.href && !item.done ? (
        <Link
          href={item.href}
          className={cn(
            "text-sm font-medium underline-offset-2 hover:underline",
            TOUCH,
            "inline-flex items-center",
          )}
        >
          {item.label}
        </Link>
      ) : (
        <span
          className={cn(
            "text-sm",
            item.done ? "text-muted-foreground line-through" : "font-medium",
          )}
        >
          {item.label}
        </span>
      )}
      {item.optional ? (
        <span className="text-xs text-muted-foreground">Optional</span>
      ) : null}
      {item.key === "payment" && !item.done ? (
        <SkipPayment onSkip={onSkipPayment} />
      ) : null}
    </li>
  );
}

/**
 * The vendor's way back into setup: every step, which are done, and a link to
 * the next one. Browser-only facts (QR page seen, payment skipped, hidden) are
 * read after mount so the server render and first client render agree. It waits
 * until the orders tour has been seen so the tour (where things are) and this
 * card (what is left) never compete on the first visit.
 */
export function SetupChecklist({
  booth,
  hasOrders,
  ordersTourSeen,
}: {
  booth: ChecklistBooth | null;
  hasOrders: boolean;
  ordersTourSeen: boolean;
}) {
  const boothId = booth?.id ?? null;
  const [expanded, setExpanded] = useState(false);
  const stored = useStoredSetup(boothId);

  if (!ordersTourSeen || !booth || !stored || stored.hidden) return null;

  const state = deriveChecklist({ booth, hasOrders, flags: stored.flags });
  if (state.allRequiredDone) return null;

  const skipPayment = () => writeSetupFlag("payment-skipped", booth.id);

  return (
    <section
      aria-label="Setup checklist"
      className="mb-5 rounded-xl border border-border bg-card p-4 sm:py-2.5 md:grid md:max-w-5xl md:grid-cols-[minmax(11rem,15rem)_minmax(0,1fr)_auto] md:items-center md:gap-x-6 md:gap-y-1 md:py-3"
    >
      <div className="flex items-center justify-between gap-2 md:contents">
        <p className="text-sm md:col-start-1 md:row-start-1">
          <span className="font-semibold">Setup</span>{" "}
          <span className="text-muted-foreground">
            {state.requiredDone} of {state.requiredTotal} done
          </span>
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Hide setup checklist"
          className={cn(
            "-mr-2 size-8 rounded-lg p-0 [@media(pointer:coarse)]:min-w-11 md:col-start-3 md:row-span-2 md:row-start-1 md:mr-0 md:self-center",
            TOUCH,
          )}
          onClick={writeChecklistHidden}
        >
          <X aria-hidden className="size-4" />
        </Button>
      </div>
      <div
        role="progressbar"
        aria-label="Setup progress"
        aria-valuemin={0}
        aria-valuemax={state.requiredTotal}
        aria-valuenow={state.requiredDone}
        aria-valuetext={`${state.requiredDone} of ${state.requiredTotal} steps done`}
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted md:col-start-1 md:row-start-2 md:mt-0"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width]"
          style={{
            width: `${state.requiredTotal ? (state.requiredDone / state.requiredTotal) * 100 : 0}%`,
          }}
        />
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:mt-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-1 md:col-start-2 md:row-span-2 md:row-start-1 md:mt-0 md:border-l md:border-border md:pl-6">
        {state.next ? (
          <>
            <span className="text-sm text-muted-foreground md:basis-full lg:basis-auto">
              Next: {state.next.detail}
            </span>
            <StepAction item={state.next} />
            {state.next.key === "payment" && !expanded ? (
              <SkipPayment onSkip={skipPayment} />
            ) : null}
          </>
        ) : null}
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1 self-start rounded-sm text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:ml-auto md:ml-0",
            TOUCH,
          )}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Fewer steps" : "See all steps"}
          <ChevronDown
            aria-hidden
            className={cn(
              "size-4 transition-transform",
              expanded && "rotate-180",
            )}
          />
        </button>
      </div>
      {expanded ? (
        <ol className="mt-1.5 border-t border-border pt-1.5 md:col-span-3 md:row-start-3">
          {state.items.map((item) => (
            <ItemRow key={item.key} item={item} onSkipPayment={skipPayment} />
          ))}
        </ol>
      ) : null}
    </section>
  );
}
