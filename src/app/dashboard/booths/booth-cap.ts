import type { createServerClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createServerClient>>;

/**
 * Free-plan single-active-booth cap, shared by saveBooth (activating via the
 * full edit form) and toggleBoothActive (the quick pause/resume toggle).
 * Fails closed on a count-read error so a flaky read cannot open a second booth.
 * Returns an error message, or null when the save/toggle may proceed.
 */
export async function checkActiveBoothCap(
  supabase: Supabase,
  {
    vendorId,
    maxBooths,
    excludeBoothId,
  }: {
    vendorId: string;
    maxBooths: number;
    excludeBoothId: string | undefined;
  },
  context: string,
): Promise<string | null> {
  let q = supabase
    .from("booths")
    .select("id", { count: "exact", head: true })
    .eq("vendor_id", vendorId)
    .eq("is_active", true);
  if (excludeBoothId) q = q.neq("id", excludeBoothId);
  const { count, error } = await q;
  if (error) {
    console.error(`${context} active-cap count failed`, error.message);
    return "We couldn't check your open booths. Please try again.";
  }
  if ((count ?? 0) >= maxBooths)
    return `Your plan serves ${maxBooths} open booth at a time. Pause another booth first.`;
  return null;
}

/**
 * The cap for a booth save that asks for an open booth. Only opening one
 * counts, so an already open booth stays editable while the vendor is over the
 * cap. Fails closed when the stored state cannot be read.
 */
export async function checkOpeningCap(
  supabase: Supabase,
  {
    vendorId,
    maxBooths,
    boothId,
  }: { vendorId: string; maxBooths: number; boothId: string | undefined },
  context: string,
): Promise<string | null> {
  if (boothId) {
    const { data: stored, error } = await supabase
      .from("booths")
      .select("is_active")
      .eq("id", boothId)
      .maybeSingle();
    if (error) {
      console.error(`${context} open state read failed`, error.message);
      return "We couldn't check your open booths. Please try again.";
    }
    if (stored?.is_active) return null;
  }
  return checkActiveBoothCap(
    supabase,
    { vendorId, maxBooths, excludeBoothId: boothId },
    context,
  );
}
