import Link from "next/link";
import { CalendarDays, Plus } from "lucide-react";
import { EmptyState } from "@merqo/ui";
import { Button } from "@merqo/ui/primitives";

import { LoadErrorBanner } from "./board-sections";

function NoBoothsTicket() {
  return (
    <EmptyState
      className="mx-auto mt-10 max-w-md"
      title="No booths yet"
      description="Set up a booth to start receiving orders. Once it's live, every order lands here in real time."
      actions={
        <>
          <Button asChild className="rounded-lg">
            <Link href="/dashboard/booths/new">
              <Plus className="size-4" /> Add your first booth
            </Link>
          </Button>
          <Button asChild variant="outline" className="rounded-lg">
            <Link href="/dashboard/booths/new?mode=event">
              <CalendarDays className="size-4" /> Set up for an event
            </Link>
          </Button>
        </>
      }
    />
  );
}

export function DisconnectedBanner({ offline = false }: { offline?: boolean }) {
  return (
    <div
      role="status"
      className="mb-5 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning"
    >
      {offline
        ? "You're offline. New orders won't appear and changes can't be saved until your signal is back; the board refreshes automatically."
        : "Live updates interrupted, reconnecting. New orders may be delayed; the board re-syncs automatically once it's back."}
    </div>
  );
}

export function LiveStatusBanner({
  status,
  online,
}: {
  status: "connecting" | "connected" | "disconnected";
  online: boolean;
}) {
  if (online && status !== "disconnected") return null;
  return <DisconnectedBanner offline={!online} />;
}

export function AllCaughtUp() {
  return (
    <EmptyState
      className="mt-10 py-20"
      title="All caught up"
      description="No active orders. Standing by."
    />
  );
}

export function NoBoothsState({ loadError }: { loadError: boolean }) {
  return loadError ? <LoadErrorBanner /> : <NoBoothsTicket />;
}

export function EmptyColumn({ children }: { children: string }) {
  return <EmptyState size="compact" title={children} />;
}
