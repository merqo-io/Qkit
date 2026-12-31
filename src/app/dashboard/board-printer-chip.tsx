"use client";

import {
  Ban,
  CircleAlert,
  CircleHelp,
  ExternalLink,
  Printer,
  PrinterCheck,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import {
  Button,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@merqo/ui/primitives";

import { useBoothPrinters } from "@/hooks/use-booth-printers";
import type { PrinterStatusView } from "@/hooks/use-printer-status";
import type { BoothView } from "./board-booths";

// Worst first: several booths show the first of these that any of them is in.
const STATES = [
  "offline",
  "none",
  "not_printing",
  "unknown",
  "checking",
  "connected",
] as const;

type ChipState = (typeof STATES)[number];

const CHIP: Record<
  ChipState,
  {
    label: string;
    icon: LucideIcon;
    mark?: LucideIcon;
    className: string;
  }
> = {
  offline: {
    label: "Printer offline",
    icon: Printer,
    mark: TriangleAlert,
    className:
      "border-destructive/50 bg-destructive/10 text-destructive hover:text-destructive",
  },
  none: {
    label: "No printer",
    icon: Printer,
    mark: CircleAlert,
    className:
      "border-warning/60 bg-warning/10 text-warning hover:text-warning",
  },
  not_printing: {
    label: "Not printing",
    icon: Printer,
    mark: Ban,
    className:
      "border-warning/60 bg-warning/10 text-warning hover:text-warning",
  },
  unknown: {
    label: "Printer not checked",
    icon: Printer,
    mark: CircleHelp,
    className: "text-muted-foreground",
  },
  checking: {
    label: "Checking printer",
    icon: Printer,
    className: "text-muted-foreground",
  },
  connected: {
    label: "Printer connected",
    icon: PrinterCheck,
    className: "text-muted-foreground",
  },
};

// PrintKit records no last-seen time for a 4G printer, so its "offline" says nothing.
function isUnreported(view: PrinterStatusView): boolean {
  return view.kind === "printer" && view.printer.connector === "vendor_cloud";
}

function chipState(view: PrinterStatusView): ChipState {
  switch (view.kind) {
    case "loading":
      return "checking";
    case "none":
      return "none";
    case "not_entitled":
      return "not_printing";
    case "unreachable":
    case "unconfigured":
      return "unknown";
    case "printer":
      if (isUnreported(view)) return "unknown";
      return view.printer.state === "online" ? "connected" : "offline";
  }
}

function sentence(view: PrinterStatusView): string {
  if (isUnreported(view)) {
    return "This printer doesn't report whether it's on, so check it at the booth.";
  }
  if (view.kind === "unconfigured") return "Printing isn't configured yet.";
  if (view.kind === "unreachable") return "Can't check the printer right now.";
  switch (chipState(view)) {
    case "connected":
      return "Tickets will print.";
    case "offline":
      return "Switch the printer on, or open PrintKit to check it.";
    case "none":
      return "Printing is on, but no printer is set up for this booth yet.";
    case "not_printing":
      return "Label printing isn't included in your plan, so orders won't print.";
    default:
      return "Checking the printer.";
  }
}

export function BoardPrinterChip({
  booths,
  selectedBooth,
  boothIsActive,
  className,
}: {
  booths: BoothView[];
  selectedBooth: BoothView | undefined;
  boothIsActive: (b: BoothView) => boolean;
  className?: string;
}) {
  // A booth the vendor is looking at counts even while paused.
  const only = booths.length === 1 ? booths[0] : undefined;
  const lookedAt = selectedBooth ?? only;
  const candidates = lookedAt
    ? [lookedAt]
    : booths.filter((b) => boothIsActive(b) && !b.over_limit);
  const scope = candidates.filter((b) => b.prints_labels);
  const views = useBoothPrinters(scope.map((b) => b.id));
  if (scope.length === 0) return null;

  const states = views.map(chipState);
  const worst = STATES.find((s) => states.includes(s)) ?? "checking";
  const { label, icon: Icon, mark: Mark, className: tone } = CHIP[worst];

  return (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className={cn(className, "max-sm:px-0", tone)}
            aria-label={label}
          >
            <span className="relative inline-flex">
              <Icon className="size-4" />
              {Mark && (
                <Mark className="absolute -top-1.5 -right-1.5 size-2.5 rounded-full bg-background" />
              )}
            </span>
            <span className="hidden sm:inline">{label}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="space-y-4 text-sm">
          {scope.map((booth, i) => {
            const view = views[i]!;
            const manageUrl = "manageUrl" in view ? view.manageUrl : null;
            return (
              <div key={booth.id} className="space-y-1">
                {scope.length > 1 && (
                  <p className="font-semibold">{booth.name}</p>
                )}
                {view.kind === "printer" && (
                  <p className="font-medium">{view.printer.displayName}</p>
                )}
                <p className="text-muted-foreground">{sentence(view)}</p>
                {manageUrl && (
                  <Button asChild variant="outline" className="h-11 w-full">
                    <a
                      href={manageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open PrintKit
                      <ExternalLink className="size-3.5" />
                    </a>
                  </Button>
                )}
              </div>
            );
          })}
        </PopoverContent>
      </Popover>
      <span role="status" className="sr-only">
        {label}
      </span>
    </>
  );
}
