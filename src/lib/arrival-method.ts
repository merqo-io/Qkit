import type { ArrivalConfirmMethod } from "@/lib/types";
import type { createServerClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createServerClient>>;

/**
 * Whether a read or write of booths failed only because migration 0159 has not
 * been applied: Postgres reports an unknown column on a read, PostgREST's
 * schema cache on a write.
 */
export function isMissingArrivalMethodColumn(error: {
  code?: string;
  message?: string;
}): boolean {
  return (
    (error.code === "42703" || error.code === "PGRST204") &&
    (error.message ?? "").includes("arrival_confirm_method")
  );
}

/**
 * Each booth's arrival method, by booth id. A booth absent from the result is
 * on 'tap', which is also what a missing column gives. Any other failed read
 * gives null: the method is then unknown, and no caller may treat it as 'tap'.
 * The column is read on its own so that neither can fail the caller's page.
 */
export async function readArrivalMethods(
  supabase: Client,
  boothIds: string[],
): Promise<Partial<Record<string, ArrivalConfirmMethod>> | null> {
  if (boothIds.length === 0) return {};
  const { data, error } = await supabase
    .from("booths")
    .select("id, arrival_confirm_method")
    .in("id", boothIds);
  if (error) {
    if (isMissingArrivalMethodColumn(error)) return {};
    console.error("readArrivalMethods failed", error.message);
    return null;
  }
  return Object.fromEntries(
    (data ?? []).map((b) => [b.id, b.arrival_confirm_method ?? "tap"]),
  );
}
