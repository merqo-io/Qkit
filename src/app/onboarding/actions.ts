"use server";

import { createServerClient } from "@/lib/supabase/server";
import {
  getOrCreateVendorProfile,
  patchVendorProfile,
} from "@/lib/merqo/vendor-profile";
import {
  onboardingInputSchema,
  type OnboardingInput,
} from "@/lib/booth/starter-templates";
import { seedFirstBooth } from "./seed-first-booth";
import { fail, ok, type ActionResult } from "@/lib/action-result";

// merqo's SQL default, set when the hub or another kit creates the profile first.
const PLACEHOLDER_STALL_NAME = "My Stall";

type CreateVendorResult = ActionResult<{ boothId: string | null }>;

export async function createVendor(
  input: OnboardingInput,
): Promise<CreateVendorResult> {
  const parsed = onboardingInputSchema.safeParse(input);
  if (!parsed.success) return fail("Invalid name or booth type");

  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Not authenticated");

  const { error } = await supabase.from("vendors").insert({ id: user.id });

  // 23505 = unique violation: the row already exists, treat as success.
  if (error && error.code !== "23505") {
    console.error("createVendor failed", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
    });
    return fail("Could not create vendor");
  }

  // Seed the shared merqo profile with the chosen stall name — qkit.vendors
  // has nowhere to put it since migration 0069. get_or_create_vendor_profile
  // is idempotent, so this is safe even on the 23505 (row-already-exists) path.
  try {
    const profile = await getOrCreateVendorProfile(
      supabase,
      user.id,
      parsed.data.name,
    );
    if (
      profile.stall_name === PLACEHOLDER_STALL_NAME &&
      parsed.data.name !== PLACEHOLDER_STALL_NAME
    ) {
      await patchVendorProfile(supabase, user.id, {
        stallName: parsed.data.name,
      });
    }
  } catch (err) {
    console.error(
      "createVendor: seeding merqo profile failed",
      err instanceof Error ? err.message : err,
    );
    return fail("Could not create vendor");
  }

  // Only the call that created the row seeds; the unique key makes that atomic.
  const boothId = error
    ? null
    : await seedFirstBooth(
        supabase,
        user.id,
        parsed.data.name,
        parsed.data.boothType,
      );
  return ok({ boothId });
}
