import { createServerClient, createServiceClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createServiceClient>>;
type Outcome = { error: { code?: string } | null };

/** Postgres "insufficient_privilege": the role holds no EXECUTE on the function. */
const PERMISSION_DENIED = "42501";

/**
 * Call place_order, hold_cart or booth_availability as the server. Migrations
 * are applied by hand after the code deploys, and until 0154 grants the service
 * role EXECUTE, that call is refused: repeat it as the visitor.
 */
export async function serverOnlyRpc<T extends Outcome>(
  call: (client: Client) => PromiseLike<T>,
): Promise<T> {
  const result = await call(await createServiceClient());
  if (result.error?.code !== PERMISSION_DENIED) return result;
  return call(await createServerClient());
}
