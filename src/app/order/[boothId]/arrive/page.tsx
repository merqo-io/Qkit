import { notFound } from "next/navigation";
import { orderBoothIdSchema } from "@/lib/schemas";
import { readArrivalMethods } from "@/lib/arrival-method";
// eslint-disable-next-line no-restricted-imports -- anonymous scan target; reads public booth flags by booth id, server-only
import { createServiceClient } from "@/lib/supabase/server";
import { ArriveCheckIn } from "./arrive-check-in";
import type { ArrivalConfirmMethod } from "@/lib/types";

interface Props {
  params: Promise<{ boothId: string }>;
}

export const revalidate = 0;

function Notice({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="space-y-3 text-center">
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      <p className="text-base text-muted-foreground">{detail}</p>
    </div>
  );
}

function ArriveBody({
  boothId,
  booth,
  method,
}: {
  boothId: string;
  booth: { name: string; requires_arrival_confirm: boolean } | null;
  method: ArrivalConfirmMethod | "unknown";
}) {
  if (!booth)
    return (
      <Notice
        title="Booth not found"
        detail="Ask the staff at the counter for help."
      />
    );
  if (!booth.requires_arrival_confirm)
    return (
      <Notice
        title={booth.name}
        detail="No check-in is needed here. Your order page shows how your order is going."
      />
    );
  return (
    <>
      <h1 className="break-words text-center text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        {booth.name}
      </h1>
      <ArriveCheckIn boothId={boothId} method={method} />
    </>
  );
}

/**
 * Where the counter's arrival poster points, see ./README.md. No login and no
 * order in the URL: the orders offered are the ones this phone saved, and
 * confirmArrival checks each one's own token.
 */
export default async function ArrivePage({ params }: Props) {
  const { boothId } = await params;
  if (!orderBoothIdSchema.safeParse(boothId).success) notFound();

  const supabase = await createServiceClient();
  const { data: booth, error } = await supabase
    .from("booths")
    .select("name, requires_arrival_confirm")
    .eq("id", boothId)
    .maybeSingle();
  // A failed read must not tell a customer at the counter the booth is gone.
  if (error) throw new Error(`arrive: booth read failed: ${error.message}`);
  const methods = booth?.requires_arrival_confirm
    ? await readArrivalMethods(supabase, [boothId])
    : {};
  const method = methods ? (methods[boothId] ?? "tap") : "unknown";

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center gap-6 bg-background px-5 py-10">
      <ArriveBody boothId={boothId} booth={booth} method={method} />
    </div>
  );
}
