"use client";

import { useEffect, useState } from "react";
import QRCode from "react-qr-code";
import { ExternalLink, Tv } from "lucide-react";
import { toast } from "sonner";
import { defaultBoardBoothId } from "./board-derive";
import { readLastBoardBooth, writeLastBoardBooth } from "./last-board-booth";
import { writeTvOpened } from "@/lib/setup-checklist-storage";
import { CopyButton } from "@merqo/ui";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@merqo/ui/primitives";

// Pills read at a glance up to a handful of booths; past that they wrap into a
// wall, so a dropdown takes over.
export const BOOTH_PILLS_MAX = 5;

const CHOSEN_BOOTH_KEY = "qkit:customer-screen-booth";

function readChosenBooth(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(CHOSEN_BOOTH_KEY);
  } catch {
    return null;
  }
}

function writeChosenBooth(boothId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CHOSEN_BOOTH_KEY, boothId);
  } catch {
    return;
  }
}

type Booth = { id: string; name: string; walkup_default?: boolean };

/** The public big-number queue screen for one booth. */
export function customerScreenUrl(origin: string, boothId: string): string {
  return `${origin}/order/${boothId}/display`;
}

// A separate window, not a tab: a tab cannot be dragged to another screen
// without tearing it off first, and that step is what vendors got stuck on.
// Sized to open as a window on any laptop; it is made full screen on the TV.
const WINDOW_FEATURES = "popup,width=1280,height=720";

function ScreenOptions({ booth }: { booth: Booth }) {
  // Rendered only once the dialog is open, so always in the browser.
  const url = customerScreenUrl(window.location.origin, booth.id);

  function openWindow() {
    const opened = window.open(url, `qkit-screen-${booth.id}`, WINDOW_FEATURES);
    if (!opened)
      toast.error(
        "Your browser blocked the window. Allow pop-ups for this site, or use the link below.",
      );
  }

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">
          A TV or monitor plugged into this computer
        </h3>
        <p className="text-sm text-muted-foreground">
          A new window opens. Drag it onto the TV, then make it full screen.
        </p>
        <Button
          type="button"
          className="h-11 w-full rounded-xl font-semibold"
          onClick={openWindow}
        >
          <ExternalLink className="size-4" />
          Open the screen
        </Button>
      </section>

      <div className="perforation" />

      <section className="space-y-3">
        <h3 className="text-sm font-semibold">An iPad or another device</h3>
        <p className="text-sm text-muted-foreground">
          Scan this with its camera. It needs no login, and works in any
          browser.
        </p>
        {/* pb-2 on top of the section's space-y-3 puts 20px between the code
            and its button, the same gap as between the dialog's sections. */}
        <div className="flex justify-center pb-2">
          <div className="rounded-xl border border-border bg-paper p-3">
            <QRCode
              value={url}
              size={176}
              style={{ height: "auto", maxWidth: "100%", width: "176px" }}
            />
          </div>
        </div>
        <CopyButton
          value={url}
          size="default"
          className="h-11 w-full rounded-xl"
          label="Copy the link"
          onError={() => toast.error("Could not copy. Scan the code instead.")}
        />
      </section>
    </div>
  );
}

function BoothPicker({
  booths,
  selectedId,
  onChoose,
}: {
  booths: Booth[];
  selectedId: string;
  onChoose: (id: string) => void;
}) {
  return (
    <>
      {booths.length > BOOTH_PILLS_MAX && (
        <Select value={selectedId} onValueChange={onChoose}>
          <SelectTrigger aria-label="Booth" className="min-h-11 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {booths.map((b) => (
              <SelectItem key={b.id} value={b.id} className="min-h-11">
                {b.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {booths.length > 1 && booths.length <= BOOTH_PILLS_MAX && (
        <RadioGroup
          aria-label="Booth"
          value={selectedId}
          onValueChange={onChoose}
          className="flex flex-wrap gap-2"
        >
          {booths.map((b) => (
            <label
              key={b.id}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                b.id === selectedId
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground",
              )}
            >
              <RadioGroupItem value={b.id} />
              {b.name}
            </label>
          ))}
        </RadioGroup>
      )}
    </>
  );
}

/**
 * The board's way to the customer-facing queue screen (/order/{id}/display).
 * It is a plain public web page, so the two ways offered cover every setup a
 * stall has brought: a window to drag onto a TV or an iPad used as an extended
 * display, in whatever browser the laptop runs, and a code to scan for a
 * device that is not attached to the computer at all.
 */
export function CustomerScreenButton<T extends Booth>({
  booths,
  defaultBoothId,
  boothIsActive = () => true,
  size = "default",
  iconOnly = false,
}: {
  booths: T[];
  defaultBoothId?: string;
  // Lets the All tab skip paused booths when it picks a booth to open on.
  boothIsActive?: (b: T) => boolean;
  // "sm" matches a row of small buttons, as on a booth card.
  size?: "default" | "sm";
  // The TV icon alone, named by a hover tooltip, as on a booth card's row of
  // icon buttons. The board header keeps the word.
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [lastBooth, setLastBooth] = useState<string | null>(null);
  const [rememberedId, setRememberedId] = useState<string | null>(null);
  const booth =
    booths.find((b) => b.id === chosenId) ??
    booths.find((b) => b.id === rememberedId) ??
    booths.find(
      (b) =>
        b.id ===
        defaultBoardBoothId(
          booths,
          defaultBoothId ?? "all",
          boothIsActive,
          lastBooth,
        ),
    ) ??
    booths[0];
  const boothId = booth?.id;
  useEffect(() => {
    if (!open || !boothId) return;
    writeTvOpened();
    writeLastBoardBooth(boothId);
  }, [open, boothId]);
  if (booths.length === 0) return null;

  function chooseBooth(id: string) {
    setChosenId(id);
    writeChosenBooth(id);
  }

  const trigger = (
    <Button
      type="button"
      variant="outline"
      size={size}
      className={cn(
        iconOnly ? "rounded-lg" : "rounded-full",
        "pointer-coarse:h-11 pointer-coarse:min-w-11 max-sm:h-11 max-sm:min-w-11",
      )}
      onClick={() => {
        setChosenId(null);
        setRememberedId(readChosenBooth());
        setLastBooth(readLastBoardBooth());
        setOpen(true);
      }}
      aria-label="Customer screen"
    >
      <Tv className="size-3.5" />
      {iconOnly ? (
        <span className="hidden pointer-coarse:inline">Customer screen</span>
      ) : (
        <span className="hidden sm:inline">Customer screen</span>
      )}
    </Button>
  );

  return (
    <>
      {iconOnly ? (
        <Tooltip>
          <TooltipTrigger asChild>{trigger}</TooltipTrigger>
          <TooltipContent>Customer screen</TooltipContent>
        </Tooltip>
      ) : (
        trigger
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Customer screen</DialogTitle>
            <DialogDescription>
              A big-number screen for the queue. It shows which orders are being
              made and which are ready to collect.
            </DialogDescription>
          </DialogHeader>
          <BoothPicker
            booths={booths}
            selectedId={booth.id}
            onChoose={chooseBooth}
          />
          {open && <ScreenOptions booth={booth} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
