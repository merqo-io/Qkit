import type { PostgrestError } from "@supabase/supabase-js";
import { isMissingArrivalMethodColumn } from "@/lib/arrival-method";
import type { ArrivalConfirmMethod } from "@/lib/types";

/**
 * Runs a booth write, again without the arrival method when migration 0159 is
 * not applied, so the rest of the form still saves.
 */
export async function writeBoothRow<
  Row extends { arrival_confirm_method?: ArrivalConfirmMethod },
  R extends { error: PostgrestError | null },
>(
  row: Row,
  write: (values: Omit<Row, "arrival_confirm_method"> | Row) => Promise<R>,
): Promise<{ result: R; scanNotSaved?: boolean }> {
  const result = await write(row);
  if (!result.error || !isMissingArrivalMethodColumn(result.error))
    return { result };
  const { arrival_confirm_method: method, ...rest } = row;
  return {
    result: await write(rest),
    ...(method === "qr_scan" ? { scanNotSaved: true } : {}),
  };
}
