import { test, expect, type Page } from "@playwright/test";
import { BOOTH, placeClaimedOrder } from "./customer-flow";
import { E2E_BASE_URL } from "./paykit-mock";
import { signInSeedVendor } from "./vendor-auth";

// The board's whole fulfillment path for one QR order, against the real
// local Supabase: the vendor accepts the claimed payment in the board's Check
// payment pop-up (the mock takes the decision and calls qkit back), which
// starts the order, then marks it ready and hands it over, while the
// customer's status page and the booth's TV screen follow along. Requires the
// coffee-cart seed.

// Other specs leave their own orders on the seeded booth's board, so every
// lookup is scoped to this order's ticket, never to the board as a whole.
function ticket(board: Page, number: string) {
  const menu = board.getByRole("button", {
    name: `More actions for order #${number}`,
  });
  const action = board.getByRole("button", {
    name: /^(Start|Mark ready|Complete|Check payment)$/,
  });
  // The innermost element holding both the ticket's menu and its next-step
  // button is the ticket itself.
  return {
    menu,
    card: board
      .locator("div")
      .filter({ has: menu })
      .filter({ has: action })
      .last(),
  };
}

test("vendor starts, readies and hands over a customer's order", async ({
  browser,
  baseURL,
}) => {
  // Two browsers' worth of polling (5s each) on a dev server compiling the
  // dashboard for the first time.
  test.setTimeout(180_000);

  const customerContext = await browser.newContext();
  const customer = await customerContext.newPage();
  const number = await placeClaimedOrder(customer, "Grace");

  const vendorContext = await browser.newContext();
  await signInSeedVendor(vendorContext, baseURL ?? E2E_BASE_URL);
  const board = await vendorContext.newPage();
  await board.goto("/dashboard");
  await expect(board).toHaveURL(/\/dashboard$/);

  const { menu, card } = ticket(board, number);
  await expect(menu).toBeVisible({ timeout: 30_000 });
  // The footer timer ("0m") renders only once the board has mounted
  // (useNow is null on the server). A tap before that lands on server HTML
  // with no handler, which a cold CI dev server makes likely.
  await expect(card.getByLabel(/minutes since arrival/)).toBeVisible({
    timeout: 30_000,
  });

  // A claimed payment is judged in the pop-up, without leaving the board.
  await expect(card.getByText("Says paid")).toBeVisible();
  await expect(card.getByRole("button", { name: "Start" })).toHaveCount(0);
  await card.getByRole("button", { name: "Check payment" }).click();
  const popup = board.getByRole("dialog");
  const fallback = popup.getByRole("link", { name: "Open in PayKit" });
  const fallbackUrl = new URL((await fallback.getAttribute("href")) ?? "");
  expect(fallbackUrl.pathname).toBe("/dashboard/confirm");
  await expect(popup.getByRole("button", { name: "Not received" })).toBeVisible(
    {
      timeout: 30_000,
    },
  );
  await popup.getByRole("button", { name: "Yes, start order" }).click();
  // With other specs' payments still waiting, the pop-up offers the next one
  // instead of closing.
  const back = popup.getByRole("button", { name: "Back to board" });
  await expect(async () => {
    if (await back.isVisible()) await back.click();
    await expect(popup).toHaveCount(0, { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });

  const markReady = card.getByRole("button", { name: "Mark ready" });
  await expect(async () => {
    await board.reload();
    await expect(markReady).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await markReady.click();

  // The board defaults to two columns: the ready order waits at the bottom of
  // Preparing, still offering its Complete action, and no Ready column exists.
  await expect(board.getByRole("heading", { name: /^Ready \(/ })).toHaveCount(
    0,
  );
  await expect(
    board
      .locator("section")
      .filter({ has: board.getByRole("heading", { name: /^Preparing \(/ }) })
      .getByRole("button", { name: `More actions for order #${number}` }),
  ).toBeVisible({ timeout: 20_000 });

  // The customer's page polls; it turns to ready on its own.
  await expect(customer.getByText("It's ready").first()).toBeVisible({
    timeout: 30_000,
  });

  // The booth's TV screen lists the number under "Ready for pickup".
  const tv = await customerContext.newPage();
  await tv.goto(`/order/${BOOTH}/display`);
  const readyColumn = tv
    .locator("section")
    .filter({ has: tv.getByRole("heading", { name: "Ready for pickup" }) });
  await expect(readyColumn.getByText(number, { exact: true })).toBeVisible({
    timeout: 20_000,
  });

  const pickedUp = card.getByRole("button", { name: "Complete" });
  await expect(pickedUp).toBeVisible({ timeout: 20_000 });
  await pickedUp.click();

  // Off the board, and collected on both screens.
  await expect(menu).toHaveCount(0, { timeout: 30_000 });
  await expect(customer.getByText("Collected. Enjoy!").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(readyColumn.getByText(number, { exact: true })).toHaveCount(0, {
    timeout: 20_000,
  });

  await vendorContext.close();
  await customerContext.close();
});
