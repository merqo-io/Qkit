import { PageContainer } from "@merqo/ui";
import { notFound } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { requireEntitledVendor } from "@/lib/supabase/get-entitlement";
import {
  parseMenuCategories,
  parseMenuItems,
  parseModifierGroups,
} from "@/lib/schemas";
import { MenuManager } from "../../menu-manager";

export const revalidate = 0;

interface Props {
  params: Promise<{ boothId: string }>;
  searchParams: Promise<{ new?: string }>;
}

export default async function BoothMenuPage({ params, searchParams }: Props) {
  const { boothId } = await params;
  const { new: isNewParam } = await searchParams;
  const { vendor, entitlement } = await requireEntitledVendor();

  const supabase = await createServerClient();
  // RLS scopes this to the vendor's own booths; a foreign id returns null.
  const { data: booth } = await supabase
    .from("booths")
    .select(
      "id, name, menu_items, menu_categories, modifier_groups, menu_revision, daily_cup_cap, max_items_per_order",
    )
    .eq("id", boothId)
    .maybeSingle();

  if (!booth) notFound();

  const items = parseMenuItems(booth.menu_items).map((m) => ({
    id: m.id,
    name: m.name,
    description: m.description,
    price_cents: m.price_cents,
    cost_cents: m.cost_cents,
    image_url: m.image_url ?? null,
    option_groups: m.option_groups,
    available: m.available,
    stock: m.stock,
    excludeFromBoothLimit: m.excludeFromBoothLimit,
    minOrderQty: m.minOrderQty,
    category: m.category,
  }));
  const categories = parseMenuCategories(booth.menu_categories);
  const library = parseModifierGroups(booth.modifier_groups);

  return (
    <PageContainer width="form">
      <MenuManager
        key={booth.menu_revision}
        menuRevision={booth.menu_revision}
        vendorId={vendor.id}
        boothId={booth.id}
        boothName={booth.name}
        entitlement={entitlement}
        hasBoothLimit={
          booth.daily_cup_cap !== null && booth.daily_cup_cap !== undefined
        }
        maxItemsPerOrder={booth.max_items_per_order ?? null}
        initialItems={items}
        initialCategories={categories}
        initialLibrary={library}
        isNewBooth={isNewParam === "1"}
      />
    </PageContainer>
  );
}
