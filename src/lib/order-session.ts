import { cookies } from "next/headers";
import { uuidSchema } from "@/lib/schemas";

const COOKIE = "qkit_order_sid";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

/** The id this browser already holds, without minting one. */
export async function peekOrderSessionId(): Promise<string | null> {
  const value = (await cookies()).get(COOKIE)?.value;
  return uuidSchema.safeParse(value).success ? (value as string) : null;
}

/**
 * Opaque per-browser id for the order and discount-code limiters and the basket
 * stock hold. Minted by the server
 * (the per-IP cap bounds clients that forge or drop it).
 * Venue Wi-Fi puts many customers behind one IP; this keeps them apart.
 */
export async function orderSessionId(): Promise<string> {
  const existing = await peekOrderSessionId();
  if (existing) return existing;
  const store = await cookies();
  const sid = crypto.randomUUID();
  store.set(COOKIE, sid, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
  return sid;
}
