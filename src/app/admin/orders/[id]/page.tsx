import { notFound } from "next/navigation";
import { BackButton } from "@merqo/ui";
import { requireAdmin } from "@/lib/admin/access";
// eslint-disable-next-line no-restricted-imports -- admin reads order side tables that RLS hides; gated by requireAdmin
import { createServiceClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/schemas";
import { loadOrderDetail } from "@/lib/admin/order-inspector-queries";
import { OrderDetail } from "./order-detail";
import { ADMIN_WIDTH } from "../../page-width";

export const revalidate = 0;

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const parsed = uuidSchema.safeParse((await params).id);
  if (!parsed.success) notFound();
  const supabase = await createServiceClient();
  const detail = await loadOrderDetail(supabase, parsed.data);
  if (!detail) notFound();
  // eslint-disable-next-line react-hooks/purity -- the wall clock is read once per request on purpose
  const nowMs = Date.now();

  return (
    <main className={`${ADMIN_WIDTH} space-y-6 px-5 py-7`}>
      <BackButton href="/admin/orders" label="All orders" />
      <OrderDetail detail={detail} nowMs={nowMs} />
    </main>
  );
}
