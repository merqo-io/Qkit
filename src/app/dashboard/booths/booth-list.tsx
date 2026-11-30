"use client";

import { useSyncExternalStore, type ReactElement } from "react";
import Link from "next/link";
import { MediaImage } from "@/components/widgets/media-image";
import { toast } from "sonner";
import { Pencil, QrCode } from "lucide-react";
import { CopyButton } from "@merqo/ui";
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@merqo/ui/primitives";

import { Ticket } from "@/components/widgets/ticket";
import { CustomerScreenButton } from "../customer-screen-dialog";

interface BoothRow {
  id: string;
  name: string;
  is_active: boolean;
  image_url: string | null;
  itemCount: number;
  // Active but beyond the plan's serve limit — not orderable by customers.
  paused: boolean;
  // Current rotating short code → the canonical /o/{code} order URL.
  shortCode: string;
}

function overLimitExplanation(maxBooths: number | null) {
  const n = maxBooths ?? 0;
  return `Customers can't order from this booth. Your plan serves ${n} live ${n === 1 ? "booth" : "booths"} at a time. Pause another booth to switch.`;
}

/**
 * Status pill text + color for a booth. "Paused" is the vendor's own switch,
 * the word the board uses for it; a booth the plan will not serve is named
 * for that instead, so the two cannot be mistaken for each other.
 */
function boothStatus(booth: Pick<BoothRow, "paused" | "is_active">) {
  if (booth.paused)
    return { label: "Over plan limit", className: "text-status-aging" };
  if (booth.is_active) return { label: "Open", className: "text-status-ready" };
  return { label: "Paused", className: "text-muted-foreground" };
}

// Names an icon-only button on hover and keyboard focus. Touch devices get the
// visible TOUCH_LABEL text instead.
function IconTip({
  label,
  children,
}: {
  label: string;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// A tooltip needs hover, so on a touch device the control names itself in text.
const TOUCH_LABEL = "hidden pointer-coarse:inline";

const subscribeNever = () => () => {};

export function BoothList({
  booths,
  maxBooths,
}: {
  booths: BoothRow[];
  maxBooths: number | null;
}) {
  // Read on the client only: the card renders on the server too, where there
  // is no window.
  const origin = useSyncExternalStore(
    subscribeNever,
    () => window.location.origin,
    () => "",
  );
  function orderLink(shortCode: string) {
    return `${origin}/o/${shortCode}`;
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {booths.map((booth) => {
        const status = boothStatus(booth);
        return (
          <Ticket
            key={booth.id}
            shadow="none"
            radius="xl"
            clip
            className="flex flex-col"
          >
            <div className="relative h-28 w-full bg-muted">
              {booth.image_url && (
                <MediaImage
                  src={booth.image_url}
                  alt=""
                  fill
                  sizes="(max-width: 640px) 100vw, 20rem"
                  className="object-cover"
                />
              )}
            </div>
            <div className="flex flex-1 flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="font-display text-lg font-semibold leading-tight">
                  {booth.name}
                </p>
                <span
                  className={`mt-1 inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold ${status.className}`}
                >
                  <span className="size-1.5 rounded-full bg-current" />
                  {status.label}
                </span>
              </div>
              {booth.paused && (
                <p className="text-xs text-muted-foreground">
                  {overLimitExplanation(maxBooths)}
                </p>
              )}
              <p className="text-sm text-muted-foreground">
                {booth.itemCount} item{booth.itemCount === 1 ? "" : "s"}
              </p>
              <div className="mt-auto flex flex-wrap gap-2">
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="flex-1 rounded-lg"
                >
                  <Link href={`/dashboard/booths/${booth.id}`}>
                    <Pencil className="size-3.5" /> Edit
                  </Link>
                </Button>
                <IconTip label="Booth QR code">
                  <Button
                    asChild
                    size="sm"
                    variant="outline"
                    className="rounded-lg pointer-coarse:h-11 pointer-coarse:min-w-11"
                    aria-label="Booth QR code"
                  >
                    <Link href={`/dashboard/booths/${booth.id}/qr`}>
                      <QrCode className="size-3.5" />
                      <span className={TOUCH_LABEL}>QR code</span>
                    </Link>
                  </Button>
                </IconTip>
                <IconTip label="Copy order link">
                  <CopyButton
                    value={orderLink(booth.shortCode)}
                    className="rounded-lg pointer-coarse:h-11 pointer-coarse:min-w-11"
                    aria-label="Copy order link"
                    label={<span className={TOUCH_LABEL}>Copy link</span>}
                    copiedLabel={
                      <span className="sr-only">Order link copied</span>
                    }
                    onError={() =>
                      toast.error(
                        "Could not copy the link. Open the booth QR to share it.",
                      )
                    }
                  />
                </IconTip>
                {/* The board header's own button and dialog, so the two
                    open the customer screen the same way. */}
                <CustomerScreenButton
                  booths={[{ id: booth.id, name: booth.name }]}
                  size="sm"
                  iconOnly
                />
              </div>
            </div>
          </Ticket>
        );
      })}
    </div>
  );
}
