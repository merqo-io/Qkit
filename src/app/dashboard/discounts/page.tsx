import { BackButton, PageHeader, PageContainer } from "@merqo/ui";
import { createServerClient } from "@/lib/supabase/server";
import { requireEntitledVendor } from "@/lib/supabase/get-entitlement";
import { parseMenuItems } from "@/lib/schemas";
import {
  DiscountCodesManager,
  type BoothOption,
  type CodeRow,
} from "./discount-codes-manager";

export const revalidate = 0;

export default async function DiscountsPage() {
  const { vendor, entitlement } = await requireEntitledVendor();
  const supabase = await createServerClient();

  const [{ data }, { data: boothRows }] = await Promise.all([
    supabase
      .from("discount_codes")
      .select(
        "id, code, kind, value, booth_id, item_id, expires_at, max_uses, uses, active",
      )
      .eq("vendor_id", vendor.id)
      .is("source_ref", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("booths")
      .select("id, name, menu_items")
      .eq("vendor_id", vendor.id)
      .order("created_at", { ascending: true }),
  ]);

  const booths: BoothOption[] = (boothRows ?? []).map((b) => ({
    id: b.id,
    name: b.name,
    items: parseMenuItems(b.menu_items).map((m) => ({
      id: m.id,
      name: m.name,
      priced: (m.price_cents ?? 0) > 0,
    })),
  }));

  return (
    <PageContainer width="full" className="space-y-8">
      <PageHeader
        eyebrow="Sales"
        title="Discount codes"
        className="mb-8"
        back={
          <div className="-ml-2.5">
            <BackButton href="/dashboard" label="Back to board" />
          </div>
        }
      >
        Customers type a code at checkout to take money off their order.
      </PageHeader>

      <DiscountCodesManager
        codes={(data ?? []) as CodeRow[]}
        booths={booths}
        canCreate={entitlement.discountCodes}
      />
    </PageContainer>
  );
}
