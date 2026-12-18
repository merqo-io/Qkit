import { redirect } from "next/navigation";
import { insightsHref } from "../insights/redirect-target";
import type { RawSearchParams } from "@/lib/vendor-orders/filters";

export default async function StatsRedirect({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  redirect(insightsHref("overview", await searchParams));
}
