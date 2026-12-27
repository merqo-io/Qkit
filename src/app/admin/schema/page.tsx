import { PageHeader } from "@merqo/ui";
import { requireAdmin } from "@/lib/admin/access";
// eslint-disable-next-line no-restricted-imports -- the probe is service-role only; gated by requireAdmin
import { createServiceClient } from "@/lib/supabase/server";
import { environmentLabel, runSchemaProbe } from "@/lib/admin/schema-probe";
import { SchemaReportView } from "./schema-report";
import { ADMIN_WIDTH } from "../page-width";

export const revalidate = 0;

export default async function AdminSchemaPage() {
  await requireAdmin();
  const supabase = await createServiceClient();
  const result = await runSchemaProbe(() => supabase.rpc("admin_schema_probe"));
  if (result.state === "error") {
    console.error("admin schema probe failed:", result.message);
  }
  const environment = environmentLabel(process.env.VERCEL_ENV);

  return (
    <div className={`${ADMIN_WIDTH} space-y-8 px-5 py-7`}>
      <PageHeader eyebrow="Internal" title="Schema check" className="mb-8" />
      <p className="text-sm text-muted-foreground">
        Environment: {environment}
      </p>
      <SchemaReportView result={result} />
    </div>
  );
}
