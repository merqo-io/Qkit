import Link from "next/link";
import { Button, Card, CardContent } from "@merqo/ui/primitives";
import { getEarnOffer, type EarnOffer } from "@/lib/loopkit/earn-offer";

function plural(n: number) {
  return n === 1 ? "stamp" : "stamps";
}

function offerLine({
  reward_label,
  stamps_goal,
  stamps_per_order = 1,
}: EarnOffer) {
  const earn = `Earn ${stamps_per_order} ${plural(stamps_per_order)} for this order.`;
  if (!stamps_goal) return earn;
  const goal = `${stamps_goal} ${plural(stamps_goal)}`;
  const reward = reward_label
    ? goal + " = " + reward_label
    : "Collect " + goal + " for a reward";
  return `${earn} ${reward}.`;
}

export async function EarnLink({
  orderId,
  vendorId,
  loopkitBaseUrl = process.env.NEXT_PUBLIC_LOOPKIT_URL,
}: {
  orderId: string;
  vendorId: string;
  loopkitBaseUrl?: string;
}) {
  // No fallback host: unset means loopkit isn't configured, so no card.
  if (!loopkitBaseUrl) return null;
  const offer = await getEarnOffer(vendorId);
  if (!offer.enabled) return null;

  return (
    <Card className="w-full">
      <CardContent className="flex flex-col gap-3 p-4">
        <div>
          <p className="font-semibold">{offer.program_name ?? "Stamp card"}</p>
          <p className="text-base text-muted-foreground">{offerLine(offer)}</p>
        </div>
        <Button asChild className="w-full text-base">
          <Link
            href={`${loopkitBaseUrl}/earn?order=${encodeURIComponent(orderId)}`}
          >
            Collect your stamp
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
