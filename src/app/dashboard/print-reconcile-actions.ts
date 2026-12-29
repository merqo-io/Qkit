"use server";

import { after } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/supabase/get-user";
import { printkitConfigured } from "@/lib/printkit/client";
import { reconcileQueuedPrints } from "@/lib/printkit/reconcile";
import { rateLimit } from "@/lib/rate-limit";

// One run per vendor per window, however many boards poll.
const RUN_WINDOW_SECONDS = 25;

/**
 * Called on the board's poll. The work runs after the response, because the
 * client sends Server Actions one at a time and a slow PrintKit must not hold
 * up a vendor's next tap. The board's realtime channel shows what it writes.
 */
export async function reconcilePrintStatuses(): Promise<void> {
  const user = await getUser();
  if (!user) return;
  if (!printkitConfigured()) return;
  const allowed = await rateLimit(
    `printkit-reconcile:${user.id}`,
    1,
    RUN_WINDOW_SECONDS,
  );
  if (!allowed) return;

  const supabase = await createServerClient();
  after(() => reconcileQueuedPrints(supabase, user.id));
}
