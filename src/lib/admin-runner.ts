import { createAdminAction } from "@merqo/ui/admin";
import { requireAdmin } from "@/lib/admin/access";
import { admin } from "@/lib/admin-manifest";
import { createServiceClient } from "@/lib/supabase/server";

/** The one way a staff action runs: access check, then the audit rules. */
export const runAdminAction = createAdminAction({
  manifest: admin,
  requireAdmin: async () => (await requireAdmin()).user.id,
  audit: createServiceClient,
});
