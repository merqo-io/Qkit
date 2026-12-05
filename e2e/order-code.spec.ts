import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

// Short-code order entry (order-path hardening). REQUIRES the coffee-cart seed
// (supabase/seed/coffee-cart.sql) — this is the "Kopitiam Cart" booth's
// short_code, same as customer-order.spec.ts.
const CODE = "e2eKopitiam01";

test.describe("order entry code", () => {
  test("valid code renders the order page", async ({ page }) => {
    await page.goto(`/o/${CODE}`);
    await expect(
      page.getByRole("heading", { name: "Kopitiam Cart" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Customize" }).first(),
    ).toBeVisible();
    await expect(page.getByText(/this code expired/i)).not.toBeVisible();
  });

  test("bogus code hard-blocks", async ({ page }) => {
    await page.goto("/o/bogusCodeXXX");
    await expect(page.getByText(/this code expired/i)).toBeVisible();
  });
});

// The shared SocialLinksRow from @merqo/ui against real pages. Lives in this
// file because the order-lifecycle CI job runs it by name. Fixtures need the
// service-role key, so a non-local Supabase is a hard error and a missing
// local stack skips, like order-concurrency.spec.ts.
const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const sbAnon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const sbSecret = process.env.SUPABASE_SECRET_KEY;

const SOCIALS = {
  instagram: "https://instagram.com/e2e-socials",
  tiktok: "https://tiktok.com/@e2e-socials",
  website: "https://e2e-socials.example.com",
};
// Facebook is deliberately unset: an unset network must render no chip.
const EXPECTED = [
  { name: "Website", href: SOCIALS.website },
  { name: "Instagram", href: SOCIALS.instagram },
  { name: "TikTok", href: SOCIALS.tiktok },
];

function sbClient(key: string) {
  return createClient(sbUrl as string, key, {
    db: { schema: "qkit" },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

test.describe("social links row", () => {
  let admin: ReturnType<typeof sbClient>;
  let vendorId: string | undefined;
  let closedCode = "";
  let orderPath = "";

  async function insertBooth(active: boolean) {
    const shortCode = randomUUID().replace(/-/g, "").slice(0, 12);
    const { data, error } = await admin
      .from("booths")
      .insert({
        vendor_id: vendorId,
        name: `Socials ${shortCode}`,
        short_code: shortCode,
        is_active: active,
        menu_items: [
          { id: "kopi", name: "Kopi", price_cents: 140, available: true },
        ],
        social_links: SOCIALS,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error(`booth: ${error?.message}`);
    return { id: data.id as string, shortCode };
  }

  test.beforeAll(async () => {
    // Skipped on purpose when the local stack is absent, like the other specs that need it.
    test.skip(
      !sbUrl || !sbAnon || !sbSecret,
      "Supabase environment variables are not set",
    );
    const host = new URL(sbUrl as string).hostname;
    if (host !== "127.0.0.1" && host !== "localhost") {
      throw new Error(
        `Social links e2e refuses a non-local Supabase (${host})`,
      );
    }
    admin = sbClient(sbSecret as string);

    const user = await admin.auth.admin.createUser({
      email: `socials-${randomUUID()}@qkit.local`,
      email_confirm: true,
    });
    if (user.error || !user.data.user) {
      throw new Error(`createUser: ${user.error?.message}`);
    }
    vendorId = user.data.user.id;
    const vendor = await admin.from("vendors").insert({ id: vendorId });
    if (vendor.error) throw new Error(`vendor: ${vendor.error.message}`);
    const tier = await admin.from("vendor_entitlements").insert({
      vendor_id: vendorId,
      tier: "qkit",
      stats_window: "90d",
      issued_at: new Date().toISOString(),
    });
    if (tier.error) throw new Error(`entitlement: ${tier.error.message}`);

    // The booth page shows the row only while closed (an inactive booth).
    closedCode = (await insertBooth(false)).shortCode;

    // The status page needs a real order, so it uses an open booth.
    const open = await insertBooth(true);
    const placed = await sbClient(sbAnon as string).rpc("place_order", {
      p_short_code: open.shortCode,
      p_customer_name: "Socials",
      p_items: [{ menuItemId: "kopi", quantity: 1 }],
      p_idempotency_key: randomUUID(),
    });
    const order = placed.data as {
      order_number: string;
      booth_id: string;
      access_token: string;
    } | null;
    if (placed.error || !order) {
      throw new Error(`place_order: ${placed.error?.message}`);
    }
    orderPath = `/order/${order.booth_id}/${order.order_number}?t=${order.access_token}`;
  });

  test.afterAll(async () => {
    // Booths and orders cascade from the vendor row, which cascades from auth.
    if (admin && vendorId) await admin.auth.admin.deleteUser(vendorId);
  });

  async function expectRow(page: Page, scheme: "light" | "dark") {
    for (const { name, href } of EXPECTED) {
      const link = page.getByRole("link", { name, exact: true });
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute("href", href);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", /noopener/);

      // The icon is decorative: the label alone names the link.
      const icons = link.locator("svg");
      expect(await icons.count()).toBeGreaterThan(0);
      for (const icon of await icons.all()) {
        await expect(icon).toHaveAttribute("aria-hidden", "true");
      }

      await link.scrollIntoViewIfNeeded();
      const box = await link.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(43.5);
      expect(box?.width).toBeLessThanOrEqual(44.5);
      expect(box?.height).toBeGreaterThanOrEqual(43.5);
      expect(box?.height).toBeLessThanOrEqual(44.5);
      const border = await link.evaluate((el) =>
        parseFloat(getComputedStyle(el).borderTopWidth),
      );
      expect(border).toBeGreaterThan(0);
    }

    // The TikTok glyph fills with currentColor, so it vanishes if it ever
    // resolves to the chip's own background.
    const tiktok = page.getByRole("link", { name: "TikTok", exact: true });
    const colors = await tiktok.evaluate((el) => {
      const svg = el.querySelector("svg") as SVGElement;
      return {
        fill: getComputedStyle(svg).fill,
        color: getComputedStyle(svg).color,
        background: getComputedStyle(el).backgroundColor,
      };
    });
    expect(colors.fill, `${scheme} fill vs chip`).not.toBe(colors.background);
    expect(colors.color, `${scheme} color vs chip`).not.toBe(colors.background);

    await expect(
      page.getByRole("link", { name: "Facebook", exact: true }),
    ).toHaveCount(0);
  }

  for (const scheme of ["light", "dark"] as const) {
    test.describe(scheme, () => {
      test.use({ colorScheme: scheme });

      test(`closed booth page shows the three chips (${scheme})`, async ({
        page,
      }) => {
        await page.goto(`/o/${closedCode}`);
        await expectRow(page, scheme);
      });

      test(`order status page shows the three chips (${scheme})`, async ({
        page,
      }) => {
        await page.goto(orderPath);
        await expectRow(page, scheme);
      });
    });
  }
});
