import type { createServerClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createServerClient>>;

// Test orders count so the Go live step ticks (and its button hides) once one is placed, even if cancelled.
export async function boothHasOrder(
  supabase: Client,
  boothId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("orders")
    .select("id")
    .eq("booth_id", boothId)
    .limit(1);
  return (data?.length ?? 0) > 0;
}
