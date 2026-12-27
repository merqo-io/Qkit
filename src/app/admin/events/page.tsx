import { requireAdmin } from "@/lib/admin/access";
// eslint-disable-next-line no-restricted-imports -- ops_events is service-role only; gated by requireAdmin
import { createServiceClient } from "@/lib/supabase/server";
import {
  EVENT_LIMIT,
  parseOpsEventsFilter,
  shapeOpsEvents,
  windowStart,
} from "@/lib/admin/ops-events-feed";
import { loadOpsEvents } from "@/lib/admin/order-inspector-queries";
import { EventsFeed } from "./events-feed";
import { EventsFilterForm } from "./events-filter-form";
import { ADMIN_WIDTH } from "../page-width";

export const revalidate = 0;

export default async function AdminEventsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();
  const filter = parseOpsEventsFilter(await searchParams);
  const supabase = await createServiceClient();
  // eslint-disable-next-line react-hooks/purity -- the wall clock is read once per request on purpose
  const nowMs = Date.now();
  const { rows, vendorNames } = await loadOpsEvents(
    supabase,
    filter,
    windowStart(filter.window, nowMs),
    EVENT_LIMIT,
  );

  return (
    <main className={`${ADMIN_WIDTH} space-y-5 px-5 py-7`}>
      <h1 className="text-lg font-semibold">Ops events</h1>
      <EventsFilterForm filter={filter} />
      <EventsFeed events={shapeOpsEvents(rows, vendorNames)} />
    </main>
  );
}
