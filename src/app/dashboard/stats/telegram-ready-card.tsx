import { EYEBROW_CLASS } from "@/lib/utils";
import type { TelegramReadyWindow } from "./telegram-ready";

const DASH = "-";

function count(n: number | null): string {
  return n === null ? DASH : String(n);
}

function rate(r: number | null): string {
  return r === null ? DASH : `${Math.round(r * 100)}%`;
}

export function TelegramReadyCard({
  windows,
}: {
  windows: TelegramReadyWindow[];
}) {
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4">
      <h2 className={EYEBROW_CLASS}>Telegram ready alerts</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {windows.map((w) => (
          <div key={w.days} aria-label={`Last ${w.days} days`}>
            <p className="mb-2 text-sm text-muted-foreground">
              Last {w.days} days
            </p>
            <dl className="grid grid-cols-4 gap-2">
              {(
                [
                  ["Sent", count(w.sent)],
                  ["Delivered", count(w.delivered)],
                  ["Tapped", count(w.tapped)],
                  ["Tap rate", rate(w.tapRate)],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="text-lg font-semibold tabular-nums">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
