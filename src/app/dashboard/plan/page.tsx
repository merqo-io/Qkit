import { Sparkles, Ticket } from "lucide-react";
import type { ReactNode } from "react";
import { PricingLadder, fetchPlanCatalog, PageContainer } from "@merqo/ui";
import { TIER_LABEL } from "@/lib/plan";
import { merqoAuthHeaders } from "@/lib/merqo/customer-notify";
import { requireEntitledVendor } from "@/lib/supabase/get-entitlement";
import { PassCountdown } from "./pass-countdown";
import { PageHeader } from "@merqo/ui";

export const revalidate = 0;

function describePlans(currentSlug: string) {
  const descriptions: Record<string, ReactNode> = {
    [currentSlug]: (
      <span className="font-semibold text-primary">Your current plan</span>
    ),
  };
  return descriptions;
}

export default async function PlanPage() {
  const { entitlement } = await requireEntitledVendor();
  const { tier, eventPass } = entitlement;
  const merqoUrl = process.env.MERQO_BASE_URL ?? "https://www.merqo.io";
  const catalog = await fetchPlanCatalog(merqoUrl, {
    headers: merqoAuthHeaders(),
  }).catch(() => null);
  const currentListed = catalog?.plans.some((plan) => plan.slug === tier);

  return (
    <PageContainer width="form" className="space-y-7">
      <div className="flex items-end justify-between gap-3">
        <PageHeader eyebrow="Billing" title="Plan" className="mb-0" />
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold ${
            tier === "free"
              ? "bg-muted text-muted-foreground"
              : "bg-primary/10 text-primary"
          }`}
        >
          {tier === "qkit" && <Sparkles className="size-3.5" />}
          {TIER_LABEL[tier]}
        </span>
      </div>

      {eventPass?.running && <PassCountdown expiresAt={eventPass.endsAt} />}

      {eventPass && !eventPass.running && (
        <p className="flex items-center gap-2 rounded-xl border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
          <Ticket className="size-4 shrink-0 text-primary" />
          Your Event Pass starts {eventPass.startsAt.slice(0, 10)} and ends{" "}
          {eventPass.endsAt.slice(0, 10)}.
        </p>
      )}

      <p className="rounded-xl border border-dashed border-border px-4 py-3 text-center text-xs text-muted-foreground">
        <a
          href={`${merqoUrl}/dashboard`}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-primary underline underline-offset-4"
        >
          Change plan from your merqo account
        </a>
      </p>

      {catalog && !currentListed && (
        <p className="rounded-xl border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
          You are on the {TIER_LABEL[tier]} plan.
        </p>
      )}

      {catalog ? (
        <PricingLadder
          catalog={catalog}
          highlight="qkit"
          notice="Try Pro free for 30 days. Free stays free."
          slugs={catalog.plans
            .map((plan) => plan.slug)
            .filter((slug) => slug !== "starter")}
          descriptions={describePlans(tier)}
          headline
          showBillingToggle
          showComparison
          showFaq
        />
      ) : (
        <p className="rounded-xl border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
          You are on the {TIER_LABEL[tier]} plan. Prices are unavailable right
          now, please check back soon.
        </p>
      )}
    </PageContainer>
  );
}
