import Link from "next/link";
import { requireAdmin } from "@/lib/admin/access";
// eslint-disable-next-line no-restricted-imports -- admin searches orders across vendors that RLS hides; gated by requireAdmin
import { createServiceClient } from "@/lib/supabase/server";
import {
  isUnsearchableQuery,
  parseOrderSearch,
} from "@/lib/admin/order-inspector";
import { searchOrders } from "@/lib/admin/order-inspector-queries";
import { OrderList } from "./order-list";
import { OrderSearchForm } from "./order-search-form";
import { ADMIN_WIDTH } from "../page-width";

export const revalidate = 0;

function pageHref(
  params: ReturnType<typeof parseOrderSearch>,
  page: number,
): string {
  const qs = new URLSearchParams();
  if (params.q) qs.set("q", params.q);
  if (params.booth) qs.set("booth", params.booth);
  if (params.from) qs.set("from", params.from);
  if (params.to) qs.set("to", params.to);
  qs.set("page", String(page));
  return `/admin/orders?${qs.toString()}`;
}

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();
  const params = parseOrderSearch(await searchParams);
  const unsearchable = isUnsearchableQuery(params);
  const supabase = await createServiceClient();
  const result = unsearchable
    ? { rows: [], hasNext: false, boothCapped: false }
    : await searchOrders(supabase, params);
  const searched = !!(params.q || params.booth || params.from || params.to);

  return (
    <main className={`${ADMIN_WIDTH} space-y-5 px-5 py-7`}>
      <h1 className="text-lg font-semibold">Orders</h1>
      <OrderSearchForm params={params} />
      <OrderList
        rows={result.rows}
        searched={searched}
        unsearchable={unsearchable}
        boothCapped={result.boothCapped}
      />
      <div className="flex gap-3 text-sm font-semibold">
        {params.page > 1 && (
          <Link
            className="flex min-h-11 items-center"
            href={pageHref(params, params.page - 1)}
          >
            Newer
          </Link>
        )}
        {result.hasNext && (
          <Link
            className="flex min-h-11 items-center"
            href={pageHref(params, params.page + 1)}
          >
            Older
          </Link>
        )}
      </div>
    </main>
  );
}
