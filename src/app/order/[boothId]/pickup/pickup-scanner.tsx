"use client";

import { LiveRegion } from "@merqo/ui";
import { Input } from "@merqo/ui/primitives";
import { useEffect, useRef, useState } from "react";
import { confirmCollection } from "../[orderNumber]/collect-actions";

interface Props {
  boothId: string;
}

// How long a result stays up on an unattended kiosk before the next customer
// could mistake it for their own.
const CLEAR_MS = 15_000;

type Result =
  | { ok: true; displayNumber: string }
  | { ok: false; message: string };

interface ParsedScan {
  boothId: string;
  orderNumber: string;
  token: string;
}

/**
 * Parse the URL a paired HID barcode/QR scanner types into the input — the
 * customer's own order-status page URL (`/order/{boothId}/{orderNumber}
 * ?t=token`). Returns null for anything that isn't a well-formed instance of
 * that shape.
 */
function parseScan(raw: string): ParsedScan | null {
  try {
    const url = new URL(raw);
    const match = url.pathname.match(/^\/order\/([^/]+)\/([^/]+)$/);
    const token = url.searchParams.get("t");
    if (!match || !token) return null;
    return { boothId: match[1], orderNumber: match[2], token };
  } catch {
    return null;
  }
}

/**
 * Self-checkout pickup kiosk input. A Bluetooth HID scanner types the
 * decoded URL plus Enter into whatever has keyboard focus — no camera, no
 * button, just a text input that stays focused. See ../pickup/README.md for
 * the full mechanic and its honest non-security-boundary framing.
 *
 * Locks (genuinely disables, not just visually) from the Enter keystroke
 * until confirmCollection resolves, so a rapid second scan can't interleave
 * its keystrokes with an in-flight request.
 */
export function PickupScanner({ boothId }: Props) {
  const [value, setValue] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  // Lets the screen reader hear the same message again on a repeated scan.
  const [scanCount, setScanCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!busy) inputRef.current?.focus();
  }, [busy]);

  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), CLEAR_MS);
    return () => clearTimeout(timer);
  }, [result]);

  async function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || busy) return;
    const raw = value;
    setValue("");
    setResult(null);
    setScanCount((n) => n + 1);

    const parsed = parseScan(raw);
    if (!parsed) {
      setResult({ ok: false, message: "Couldn't read that scan. Try again." });
      return;
    }
    if (parsed.boothId !== boothId) {
      setResult({
        ok: false,
        message: "Wrong booth. This code is for a different one.",
      });
      return;
    }

    setBusy(true);
    try {
      const res = await confirmCollection(
        parsed.boothId,
        parsed.orderNumber,
        parsed.token,
      );
      setResult(
        res.success
          ? { ok: true, displayNumber: res.displayNumber }
          : { ok: false, message: res.error ?? "Could not complete order." },
      );
    } catch {
      setResult({
        ok: false,
        message: "Could not complete order. Scan again to check.",
      });
    } finally {
      setBusy(false);
    }
  }

  let announcement = "";
  if (result)
    announcement = result.ok
      ? `Order #${result.displayNumber} collected`
      : result.message;

  return (
    <div className="w-full max-w-md space-y-4 text-center">
      <p className="text-lg font-semibold">Scan to collect</p>
      <Input
        ref={inputRef}
        autoFocus
        disabled={busy}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => inputRef.current?.focus()}
        className="h-12 bg-card text-center"
        aria-label="Scan input"
      />
      <LiveRegion message={announcement} announceKey={scanCount} />
      {result?.ok === true && (
        <div data-testid="collected" className="text-status-ready">
          <p className="font-mono text-7xl font-bold break-all sm:text-8xl">
            #{result.displayNumber}
          </p>
          <p className="text-xl font-semibold">Collected</p>
        </div>
      )}
      {result?.ok === false && (
        <p className="text-destructive">{result.message}</p>
      )}
    </div>
  );
}
