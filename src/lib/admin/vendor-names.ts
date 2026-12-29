import type { SupabaseClient } from "@supabase/supabase-js";

export const UNKNOWN_VENDOR = "Unknown vendor";

// Keeps the request URL short however many vendors are asked for, and each
// answer well under the API row cap.
const BATCH = 100;

// merqo owns this table, so it is outside QKit's generated types. A plain
// select: merqo's profile RPC creates a row for a vendor that has none, and a
// staff view must not write.
type MerqoProfiles = {
  schema(name: "merqo"): {
    from(table: "vendor_profile"): {
      select(columns: string): {
        in(
          column: "vendor_id",
          values: string[],
        ): PromiseLike<{
          data: { vendor_id: string; stall_name: string }[] | null;
          error: { message: string } | null;
        }>;
      };
    };
  };
};

/**
 * Stall name per vendor id, "Unknown vendor" for one without a profile. Needs
 * the service-role client: RLS hides other vendors' profiles from a session.
 */
export async function vendorStallNames<
  Db,
  SchemaName extends string & Exclude<keyof Db, "__InternalSupabase">,
>(
  supabase: SupabaseClient<Db, SchemaName>,
  vendorIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(vendorIds)];
  const names = new Map(ids.map((id) => [id, UNKNOWN_VENDOR]));
  const client = supabase as unknown as MerqoProfiles;
  for (let offset = 0; offset < ids.length; offset += BATCH) {
    const { data, error } = await client
      .schema("merqo")
      .from("vendor_profile")
      .select("vendor_id, stall_name")
      .in("vendor_id", ids.slice(offset, offset + BATCH));
    if (error || !data) {
      throw new Error(
        `stall names read failed: ${error?.message ?? "no data"}`,
      );
    }
    for (const row of data) names.set(row.vendor_id, row.stall_name);
  }
  return names;
}
