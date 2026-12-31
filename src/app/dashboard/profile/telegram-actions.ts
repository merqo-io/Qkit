"use server";

import { qrSvg } from "@merqo/ui";
import {
  mintTelegramDeepLink,
  sendTelegramTest,
  type TelegramTestResult,
  unlinkTelegram,
} from "@/lib/merqo/vendor-telegram";
import { createServerClient } from "@/lib/supabase/server";
import { rateLimit, rateLimitStrict } from "@/lib/rate-limit";
import { fail, ok, type ActionResult } from "@/lib/action-result";

// The vendor id comes only from the session: unlinking bypasses RLS.
async function sessionUserId(): Promise<string | null> {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

export async function connectTelegram(): Promise<
  ActionResult<{ deepLink: string; qrSvgMarkup: string }>
> {
  const userId = await sessionUserId();
  if (!userId) return fail("Not signed in");
  if (!(await rateLimit(`telegram-link:${userId}`, 5, 60))) {
    return fail("Too many tries. Wait a minute and try again.");
  }
  const deepLink = await mintTelegramDeepLink(userId);
  if (!deepLink) return fail("Could not create a Telegram link. Try again.");
  return ok({ deepLink, qrSvgMarkup: await qrSvg(deepLink) });
}

export async function disconnectTelegram(): Promise<ActionResult> {
  const userId = await sessionUserId();
  if (!userId) return fail("Not signed in");
  if (!(await unlinkTelegram(userId))) {
    return fail("Could not disconnect Telegram. Try again.");
  }
  return ok();
}

export async function sendTestTelegram(): Promise<
  ActionResult<{ result: TelegramTestResult }>
> {
  const userId = await sessionUserId();
  if (!userId) return fail("Not signed in");
  // Fails closed: each allowed call puts a message on the vendor's phone.
  if (!(await rateLimitStrict(`telegram-test:${userId}`, 5, 3600))) {
    return fail("Too many test messages. Try again in an hour.");
  }
  return ok({ result: await sendTelegramTest(userId) });
}
