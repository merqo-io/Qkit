import { NextResponse } from "next/server";
import { z } from "zod";
import { uuidSchema } from "@/lib/schemas";
import { createServerClient } from "@/lib/supabase/server";
import {
  getPrinterStatus,
  printkitConfigured,
  registerPrintLocation,
} from "@/lib/printkit/client";

const querySchema = z.object({ booth: uuidSchema });

async function readBooth(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  id: string,
) {
  const { data, error } = await supabase
    .from("booths")
    .select("id, vendor_id, name, print_enabled")
    .eq("id", id)
    .maybeSingle();
  return error ? null : data;
}

async function registerBooth(booth: {
  id: string;
  vendor_id: string;
  name: string;
}): Promise<boolean> {
  try {
    const result = await registerPrintLocation({
      vendorId: booth.vendor_id,
      sourceRef: booth.id,
      label: booth.name,
      active: true,
    });
    if (!result.ok)
      console.error(
        "printer-status: registerPrintLocation failed",
        result.status,
        result.error,
      );
    return result.ok;
  } catch (err) {
    console.error("printer-status: registerPrintLocation failed", err);
    return false;
  }
}

/**
 * The browser's way to refresh a booth's printer status. It exists so the
 * printkit bearer secret stays on the server: the page could not call
 * printkit directly without shipping that secret to the client.
 *
 * The booth is read through the vendor's own session client, so qkit's RLS
 * decides whose booth it is.
 */
export async function GET(request: Request) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    booth: url.searchParams.get("booth") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Unknown booth" }, { status: 400 });
  }

  const booth = await readBooth(supabase, parsed.data.booth);

  if (!booth) {
    return NextResponse.json({ error: "Unknown booth" }, { status: 404 });
  }

  const result = await getPrinterStatus(booth.id);
  if (!result.ok) {
    return NextResponse.json({
      printer: null,
      reachable: false,
      configured: printkitConfigured(),
      entitled: result.status !== 403,
    });
  }

  let data = result.data;
  // Saving the booth is the only other registration, and it is best effort.
  if (booth.print_enabled && data.registered === false) {
    // The status call can be slow, and registering a stale row would revive a deleted booth.
    const fresh = await readBooth(supabase, booth.id);
    if (fresh?.print_enabled && (await registerBooth(fresh))) {
      const reread = await getPrinterStatus(booth.id);
      if (reread.ok) data = reread.data;
    }
  }

  return NextResponse.json({ ...data, reachable: true });
}
