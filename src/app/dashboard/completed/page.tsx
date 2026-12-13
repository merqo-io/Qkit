import { redirect } from "next/navigation";
import { insightsHref } from "../insights/redirect-target";
import type { RawSearchParams } from "@/lib/vendor-orders/filters";

export default async function HistoryRedirect({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  redirect(insightsHref("orders", await searchParams));
}
