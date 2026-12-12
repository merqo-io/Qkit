import { saveBooth, saveMenuItems } from "@/app/dashboard/booths/actions";
import {
  starterMenuItems,
  type StarterTemplateKey,
} from "@/lib/booth/starter-templates";
import type { createServerClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createServerClient>>;

/**
 * Gives a first-time vendor one paused booth with the starter menu for the chosen booth type so the
 * Go live page is reachable in minutes; the vendor opens it from there. Only runs while the vendor has no
 * booths. Returns the booth id, or null when nothing was seeded; never throws,
 * so a failure falls back to the empty dashboard instead of blocking signup.
 */
export async function seedFirstBooth(
  supabase: Supabase,
  vendorId: string,
  stallName: string,
  boothType: StarterTemplateKey,
): Promise<string | null> {
  try {
    const { count, error } = await supabase
      .from("booths")
      .select("id", { count: "exact", head: true })
      .eq("vendor_id", vendorId);
    if (error || count !== 0) return null;

    const booth = await saveBooth({
      name: stallName,
      image_url: null,
      is_active: false,
      hours: null,
      menu_categories: [],
      takes_payment: false,
      social_links: null,
      requires_arrival_confirm: true,
      walkup_default: false,
      print_enabled: false,
      pickup_scan_enabled: false,
      paykit_booking_id: null,
      daily_cup_cap: null,
      max_items_per_order: null,
    });
    if (!booth.success) {
      console.error("seedFirstBooth: booth create failed", booth.error);
      return null;
    }

    const menu = await saveMenuItems(
      booth.boothId,
      starterMenuItems(boothType),
    );
    if (!menu.success) {
      console.error("seedFirstBooth: starter menu failed", menu.error);
      return null;
    }

    return booth.boothId;
  } catch (err) {
    console.error(
      "seedFirstBooth failed",
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}
