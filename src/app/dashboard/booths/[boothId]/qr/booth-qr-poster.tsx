"use client";

import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import QRCode from "react-qr-code";
import { Download, Printer } from "lucide-react";
import { BackButton, downloadBlob } from "@merqo/ui";
import { Button } from "@merqo/ui/primitives";

import { Ticket } from "@/components/widgets/ticket";
import { orderPath } from "@/lib/booth/code";
import { RegenerateButton } from "./regenerate-button";
import { EYEBROW_CLASS } from "@/lib/utils";

// Demo-recording only: shows the real production domain on the QR/share-link
// card instead of the local dev URL, so a screen recording doesn't put
// "localhost" on camera. window.location.origin can't be overridden from page
// JS (spec-[Unforgeable]), so this is a build-time env override instead — see
// scripts/demo/README.md. Never set outside a throwaway recording session.
const DEMO_ORIGIN_OVERRIDE = process.env.NEXT_PUBLIC_DEMO_ORIGIN_OVERRIDE;

interface Props {
  boothId: string;
  name: string;
  isActive: boolean;
  overLimit: boolean;
  maxBooths: number | null;
  code: string;
  goLive?: ReactNode;
  // The booth confirms arrival by a counter scan, so it has a second poster.
  arrivalPoster?: boolean;
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+/, "")
      // eslint-disable-next-line sonarjs/super-linear-regex -- a single anchored quantifier ("-+$", no alternation/nested groups) has no real backtracking ambiguity to simplify further
      .replace(/-+$/, "") || "booth"
  );
}

const PNG_CAPTION_HEIGHT = 160;

// The two posters stand on the same counter, so the arrival one is told apart
// by its wording and a heavy frame that survive a black-and-white print.
function PosterChoice({
  arrive,
  onChange,
}: {
  arrive: boolean;
  onChange: (arrive: boolean) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Which poster"
      className="mb-5 grid grid-cols-2 gap-2 print:hidden"
    >
      {[
        { value: false, label: "Ordering poster" },
        { value: true, label: "Arrival poster" },
      ].map((option) => (
        <Button
          key={option.label}
          type="button"
          variant={arrive === option.value ? "default" : "outline"}
          aria-pressed={arrive === option.value}
          className="h-11 rounded-xl"
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}

function PosterHeading({ arrive, name }: { arrive: boolean; name: string }) {
  if (!arrive)
    return (
      <>
        <p className={EYEBROW_CLASS}>Scan to order</p>
        <h1 className="font-display mt-2 text-3xl font-semibold leading-tight">
          {name}
        </h1>
      </>
    );
  return (
    <div className="rounded-xl border-4 border-foreground px-4 py-4">
      <p className="text-sm font-bold uppercase tracking-[0.18em]">
        Already ordered?
      </p>
      <h1 className="font-display mt-1 text-3xl font-bold uppercase leading-tight">
        Scan when you arrive
      </h1>
      <p className="mt-2 break-words text-base">
        We start your order at {name} once you are here. This code does not take
        new orders.
      </p>
    </div>
  );
}

// The blank border, in modules, that the QR standard asks for around a code.
const QUIET_MODULES = 4;

export function BoothQrPoster({
  boothId,
  name,
  isActive,
  overLimit,
  maxBooths,
  code,
  goLive,
  arrivalPoster = false,
}: Props) {
  const qrRef = useRef<HTMLDivElement>(null);
  // origin is only known on the client. useSyncExternalStore returns the server
  // snapshot (null) during hydration, then the client snapshot — SSR-safe with
  // no hydration mismatch and no setState-in-effect.
  const origin = useSyncExternalStore(
    () => () => {},
    () => DEMO_ORIGIN_OVERRIDE || window.location.origin,
    () => null,
  );

  const [chosenArrive, setArrive] = useState(false);
  const arrive = arrivalPoster && chosenArrive;
  const path = arrive ? `/order/${boothId}/arrive` : orderPath(code);
  const url = origin ? `${origin}${path}` : null;

  function downloadPng() {
    const svg = qrRef.current?.querySelector("svg");
    if (!svg) return;

    const size = 1024;
    const svgString = new XMLSerializer().serializeToString(svg);
    const svgUrl =
      "data:image/svg+xml;base64," +
      window.btoa(unescape(encodeURIComponent(svgString)));

    // A saved image of the bare code could not be told from the ordering one.
    const captionHeight = arrive ? PNG_CAPTION_HEIGHT : 0;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size + captionHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, size, size + captionHeight);
      if (arrive) {
        ctx.fillStyle = "black";
        ctx.textAlign = "center";
        ctx.font = "bold 64px sans-serif";
        ctx.fillText("SCAN WHEN YOU ARRIVE", size / 2, 110);
      }
      // Scanners need a blank border 4 modules wide. Whole pixels per module
      // keep the edges sharp.
      const modules = Number(svg.getAttribute("viewBox")?.split(" ")[2]);
      const cell = Math.floor(size / (modules + QUIET_MODULES * 2));
      const side = cell * modules;
      const offset = Math.floor((size - side) / 2);
      ctx.drawImage(img, offset, offset + captionHeight, side, side);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const kind = arrive ? "arrival-qr" : "qr";
        downloadBlob(blob, `${slugify(name)}-${kind}.png`);
      }, "image/png");
    };
    img.src = svgUrl;
  }

  return (
    <div className="mx-auto max-w-md">
      <div className="mb-5 print:hidden">
        <BackButton
          href="/dashboard/booths"
          label="Back to booths"
          LinkComponent={Link}
        />
      </div>

      {goLive && <div className="mb-5 print:hidden">{goLive}</div>}

      {arrivalPoster && <PosterChoice arrive={arrive} onChange={setArrive} />}

      <Ticket shadow="none" className="bg-card p-8 text-center">
        <PosterHeading arrive={arrive} name={name} />

        <div className="my-7 flex justify-center">
          {/* 44px covers 4 modules of the smallest code an order link makes
              (25 modules drawn at 256px). */}
          <div
            ref={qrRef}
            className="rounded-xl border border-border bg-white p-11"
          >
            {url ? (
              <QRCode
                value={url}
                size={256}
                style={{ height: "auto", maxWidth: "100%", width: "256px" }}
              />
            ) : (
              <div className="size-64 animate-pulse rounded bg-muted" />
            )}
          </div>
        </div>

        {url && (
          <>
            <p className="text-xs text-muted-foreground">
              Can&apos;t scan? Type this link:
            </p>
            <p className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
              {url}
            </p>
          </>
        )}

        {!isActive && (
          <p className="mt-5 rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground print:hidden">
            This booth is paused, customers can&apos;t order yet. Resume it from
            the booth editor before printing.
          </p>
        )}

        {overLimit && (
          <p
            role="alert"
            className="mt-5 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-muted-foreground print:hidden"
          >
            This booth is over your plan&apos;s limit, so customers can&apos;t
            order from it yet. Your plan serves {maxBooths ?? 0} live{" "}
            {maxBooths === 1 ? "booth" : "booths"} at a time. Pause another
            booth to switch.
          </p>
        )}
      </Ticket>

      <div className="mt-5 flex gap-3 print:hidden">
        <Button
          size="lg"
          className="h-12 flex-1 rounded-xl text-base font-semibold"
          onClick={() => window.print()}
        >
          <Printer className="size-4" /> Print
        </Button>
        <Button
          size="lg"
          variant="outline"
          className="h-12 flex-1 rounded-xl text-base font-semibold"
          onClick={downloadPng}
          disabled={!url}
        >
          <Download className="size-4" /> Download PNG
        </Button>
      </div>

      {/* Regenerating replaces the ordering code; the arrival one is fixed. */}
      {!arrive && (
        <div className="mt-3 print:hidden">
          <RegenerateButton boothId={boothId} boothName={name} />
        </div>
      )}
    </div>
  );
}
