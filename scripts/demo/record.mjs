// qkit demo recorder: drives the REAL app against a LOCAL Supabase, records one
// named scene (see scenes.mjs) as vertical phone footage, and writes steps.json
// (caption + timing per beat, plus each recording's start offset) for
// compose.mjs to burn in.
//
// Prereqs: local Supabase up + migrations applied + `pnpm dev` running, and the
// demo account wiped (scripts/demo/reset.sql) before every run. See README.md.
//
// Run: node scripts/demo/record.mjs [--scene <name>] [--list]
// Out: scripts/demo/out/<scene>/{<role>.webm, steps.json}
//
// Selectors are pinned to the current app. If a beat times out, the app markup
// moved: fix the locator, not the timeout.

import { chromium } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import {
  assertLoopback,
  localDemoBaseUrl,
  localDemoDbUrl,
} from "./base-url.mjs";
import { formatSceneList, parseArgs, resolveScene } from "./scenes.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "out");

// Fixed demo identity. Must match scripts/demo/reset.sql.
const EMAIL = "demo-cart@qkit.local";
const PASSWORD = "demo-password-123";
const STALL = "Sunrise Coffee Cart";

// Event vendors care about customization, not price, so the default menu shows
// options (Milk on the hero item) and no prices. The first item is the
// customizable one; the rest are plain so a customer can one-tap "Add".
const ITEMS = [
  {
    name: "Flat White",
    groups: [{ group: "Milk", choices: ["Oat milk", "Regular", "Soy"] }],
  },
  { name: "Cold Brew" },
  { name: "Iced Mocha" },
];
// The options episode needs more than one group on the ticket.
const OPTION_ITEMS = [
  {
    name: "Flat White",
    groups: [
      { group: "Milk", choices: ["Oat milk", "Regular", "Soy"] },
      { group: "Sugar", choices: ["Normal", "Less sugar"] },
    ],
  },
  { name: "Cold Brew" },
  { name: "Iced Mocha" },
];
const PLAIN_ITEMS = [{ name: "Cold Brew" }, { name: "Iced Mocha" }];
const MULTI_BOOTHS = ["Coffee Cart", "Juice Bar", "Waffle Stand"];

const CUSTOMER = "Priya";
const WALK_IN = "Marcus";
const PAYING_CUSTOMER = "Hana";
const CROWD = [
  "Aiden",
  "Bea",
  "Chen",
  "Dina",
  "Eli",
  "Faye",
  "Gus",
  "Hugo",
  "Ivy",
  "Jun",
  "Kai",
  "Lena",
  "Mei",
  "Noah",
  "Omar",
  "Pia",
  "Quin",
  "Raj",
  "Sana",
  "Tom",
  "Uma",
  "Vik",
  "Wen",
  "Xia",
  "Yara",
  "Zane",
  "Abby",
  "Ben",
  "Cleo",
  "Dev",
  "Esme",
  "Finn",
  "Gia",
  "Hana",
  "Ian",
  "Jade",
  "Ken",
  "Liv",
  "Max",
  "Nia",
];
const CROWD_PARALLEL = 4;

const PHONE = { width: 390, height: 844 };
// The pickup screen is shown portrait so its text stays large once the clip is
// scaled to a phone; a landscape frame shrinks to a thin strip.
const TV = { width: 640, height: 880 };
const CURSOR_SCRIPT = `
  (() => {
    const add = () => {
      if (document.getElementById('__demo_cursor')) return;
      const c = document.createElement('div');
      c.id = '__demo_cursor';
      Object.assign(c.style, {
        position: 'fixed', left: '0', top: '0', zIndex: '2147483647',
        width: '20px', height: '20px', marginLeft: '-10px', marginTop: '-10px',
        borderRadius: '50%', background: 'rgba(30,30,30,0.30)',
        border: '2px solid rgba(255,255,255,0.95)',
        boxShadow: '0 1px 5px rgba(0,0,0,0.45)', pointerEvents: 'none',
        transition: 'width .08s ease, height .08s ease',
      });
      document.body.appendChild(c);
      window.addEventListener('mousemove', (e) => {
        c.style.left = e.clientX + 'px';
        c.style.top = e.clientY + 'px';
      }, { passive: true });
      window.addEventListener('mousedown', () => { c.style.width = '13px'; c.style.height = '13px'; });
      window.addEventListener('mouseup', () => { c.style.width = '20px'; c.style.height = '20px'; });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add);
    else add();
  })();
`;

// Global tempo. Below 1 is faster: every cosmetic wait and the typing cadence
// scale by it, while real waits (waitForURL, waitFor) are unaffected, so it
// stays robust. Override with DEMO_SPEED.
const SPEED = Number(process.env.DEMO_SPEED ?? 0.75);

// Pages that do unrecorded setup work: no cosmetic waits, no cursor glide, no
// per-character typing, so a scene's prerequisites cost seconds, not a minute.
const FAST = new WeakSet();

const state = {
  steps: [],
  videos: [],
  popMs: 0,
  cuts: [],
  t0: 0,
  mode: "",
  baseUrl: "",
  maskPrices: false,
};
const now = () => Date.now() - state.t0;
const beat = (ms) => new Promise((r) => setTimeout(r, ms * SPEED));
const pause = (page, ms) => (FAST.has(page) ? Promise.resolve() : beat(ms));

/** The moment the order lands: compose drops the chime here. */
function markPop() {
  state.popMs = now();
}

/**
 * Run `fn` off camera: finishRecording trims the frames it spans out of the
 * webm and shifts every later timestamp, so a route's loading skeleton never
 * reaches the clip. Single-video scenes only.
 */
async function offCamera(fn) {
  const startMs = now() + 60;
  await fn();
  state.cuts.push({ startMs, endMs: now() });
}

// The webm starts about half a second after the scene clock, so a cut's
// leading edge lands late and leaves the page's first loading frames in the
// file. A readyMs this far past the cut makes compose drop them.
const RECORDING_LAG_MS = 500;

// A bulk board action advances up to 40 orders one server call at a time, and
// the wait is cut from the clip, so it may take minutes on a slow machine.
const BULK_WAIT_MS = 600000;

/** No route loading skeleton on screen. */
const settled = (page) =>
  page.getByRole("status", { name: "Loading" }).waitFor({ state: "hidden" });

const shiftMs = (ms) =>
  state.cuts.reduce(
    (t, c) => t - Math.max(0, Math.min(ms, c.endMs) - c.startMs),
    ms,
  );

/** Drops the cut ranges and returns the trimmed file's path. mp4, because libvpx stalls on this filter. */
function trimCuts(file, startMs) {
  const drop = state.cuts
    .map(
      (c) =>
        `between(t,${((c.startMs - startMs) / 1000).toFixed(3)},${((c.endMs - startMs) / 1000).toFixed(3)})`,
    )
    .join("+");
  const out = file.replace(/\.webm$/, ".mp4");
  const res = spawnSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      file,
      "-vf",
      `select='not(${drop})',setpts=N/25/TB`,
      "-r",
      "25",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "12",
      "-pix_fmt",
      "yuv420p",
      "-an",
      out,
    ],
    { stdio: "ignore", timeout: 180000 },
  );
  if (res.status !== 0) throw new Error("ffmpeg could not trim the cuts.");
  fs.rmSync(file);
  return out;
}

/** Wrap a narrative beat: records {caption, startMs, endMs} for compose.mjs. */
async function step(caption, fn) {
  const startMs = now();
  await fn();
  state.steps.push({ caption, startMs, endMs: now() });
}

/** Glide the cursor to an element's centre, then click it (visible motion). */
async function glideClick(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  if (!FAST.has(page)) {
    const box = await locator.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
        steps: 18,
      });
      await beat(180);
    }
  }
  await locator.click();
}

/** Click a field, then type it character by character for a human cadence. */
async function slowType(page, locator, text, perCharMs = 55) {
  if (FAST.has(page)) {
    await locator.fill(text);
    return;
  }
  await glideClick(page, locator);
  await locator.pressSequentially(text, { delay: perCharMs * SPEED });
  await beat(220);
}

/** Smooth-scroll a target to the vertical centre of the viewport so the action
 *  is the focus instead of stuck at the screen edge. */
async function center(page, locator) {
  if (FAST.has(page)) {
    await locator.scrollIntoViewIfNeeded();
    return;
  }
  await locator
    .evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "smooth" }),
    )
    .catch(() => {});
  await beat(280);
}

/** Smooth-scroll the page by a distance, for the read-only scenes. */
async function scrollPage(page, px) {
  await page.evaluate(
    (y) => window.scrollBy({ top: y, behavior: "smooth" }),
    px,
  );
  await beat(900);
}

// Browser plumbing ---------------------------------------------------------

function newPageDefaults(page) {
  // Turbopack dev keeps an HMR socket open, so "load"/"networkidle" can hang;
  // navigations use domcontentloaded. Be generous on first-compile waits.
  page.setDefaultNavigationTimeout(60000);
  page.setDefaultTimeout(45000);
}

// Label printing and plan upsells must never show on camera; the booth form
// renders them inline, so the recording page hides the Printing card.
// The in-flight "Saving…" label is swapped for the idle one the moment React
// writes it, so a save never shows its transient state.
const HIDE_OFF_CAMERA_SCRIPT = `
new MutationObserver(() => {
  const walker = document.createTreeWalker(document.body ?? document, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeValue === "Saving…") {
      n.nodeValue = location.pathname.endsWith("/menu") ? "Save menu" : "Save booth";
    }
  }
}).observe(document, { childList: true, subtree: true, characterData: true });
setInterval(() => {
  for (const el of document.querySelectorAll("section h2, section h3")) {
    if (el.textContent.trim() === "Printing") {
      el.closest("section").style.display = "none";
    }
  }
  for (const el of document.querySelectorAll("button, span, a, div, p")) {
    if (el.querySelectorAll("*").length <= 3 && /^(Starter|Pro|Plus)$/.test(el.textContent.trim())) {
      el.style.visibility = "hidden";
    }
  }
}, 40);
`;

// Blurs what a free-pilot clip must not show: the dev origin (a booth that is
// not live anywhere) always, prices when the scene asks for it. Text nodes are
// blurred through their parent, and the Price and Cost inputs by placeholder.
// A MutationObserver runs before paint so no unmasked frame is recorded.
const maskScript = (prices) => `
(() => {
  const origin = /localhost|127[.]0[.]0[.]1/;
  const hit = ${prices ? "/localhost|127[.]0[.]0[.]1|[$] ?[0-9]/" : "origin"};
  const blur = (el) => {
    if (el && el.style.filter !== "blur(7px)") el.style.filter = "blur(7px)";
  };
  const sweep = () => {
    if (!document.body) return;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (hit.test(n.nodeValue)) blur(n.parentElement);
    }
    for (const el of document.querySelectorAll("input")) {
      if (origin.test(el.value)) blur(el);
      if (${prices} && el.placeholder === "Optional") blur(el);
    }
  };
  new MutationObserver(sweep).observe(document, { childList: true, subtree: true, characterData: true });
  setInterval(sweep, 40);
})();
`;

// Transparent rather than display:none so waits on toast text still resolve.
// An adopted stylesheet, because the app's CSP blocks injected <style> tags.
const HIDE_TOASTS_SCRIPT = `
const sheet = new CSSStyleSheet();
sheet.replaceSync("[data-sonner-toaster], [data-sonner-toast] { opacity: 0 !important; pointer-events: none !important; }");
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
`;

// The dev server's issue badge is not part of the product; keep it off camera.
const HIDE_DEV_BADGE_SCRIPT = `
const sheet = new CSSStyleSheet();
sheet.replaceSync("nextjs-portal { display: none !important; }");
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
`;

/** A recorded context. startMs is when its video begins on the scene clock. */
async function openRecorded(browser, sceneDir, role, opts = {}) {
  const viewport = opts.viewport ?? PHONE;
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    storageState: opts.storageState,
    recordVideo: { dir: sceneDir, size: viewport },
  });
  await context.addInitScript(CURSOR_SCRIPT);
  await context.addInitScript(HIDE_OFF_CAMERA_SCRIPT);
  await context.addInitScript(HIDE_DEV_BADGE_SCRIPT);
  await context.addInitScript(maskScript(state.maskPrices));
  if (opts.hideToasts) await context.addInitScript(HIDE_TOASTS_SCRIPT);
  // The scene clock starts at the first recorded context, so unrecorded setup
  // never shows up as blank lead-in; later contexts get a positive offset.
  if (state.videos.length === 0) state.t0 = Date.now();
  const page = await context.newPage();
  const startMs = now();
  newPageDefaults(page);
  state.videos.push({ role, context, page, startMs, viewport });
  return page;
}

/**
 * The customer pane of a split scene. It loads the booth page before the
 * vendor pane's board opens, so the pane is never a blank white lead-in.
 */
async function openCustomer(browser, sceneDir, boothId) {
  const page = await openRecorded(browser, sceneDir, "customer");
  await page.goto(`${state.baseUrl}/order/${boothId}`, {
    waitUntil: "domcontentloaded",
  });
  await page
    .getByRole("button", { name: "Add", exact: true })
    .first()
    .waitFor();
  const entry = state.videos.find((v) => v.page === page);
  if (entry) entry.readyMs = now() + RECORDING_LAG_MS * 3;
  return page;
}

/** An unrecorded context for setup and for the "other person" in a scene. */
async function openFast(browser, storageState) {
  const context = await browser.newContext({
    viewport: PHONE,
    deviceScaleFactor: 1,
    storageState,
  });
  const page = await context.newPage();
  newPageDefaults(page);
  FAST.add(page);
  return { context, page };
}

// Shared flows -------------------------------------------------------------
// Each takes a page that is either recorded (paced, with cursor) or fast.

async function signUp(page) {
  await page.goto(`${state.baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await pause(page, 900);
  const toggle = page.getByRole("button", { name: "Create an account" });
  const submit = page.getByRole("button", { name: "Create account" });
  await glideClick(page, toggle);
  // A click that lands before hydration does nothing; click again until the
  // sign-up form shows.
  for (let i = 0; i < 4 && !(await submit.isVisible()); i++) {
    await pause(page, 600);
    if (await toggle.isVisible()) await glideClick(page, toggle);
  }
  await pause(page, 300);
  await slowType(page, page.locator("#email"), EMAIL);
  await slowType(page, page.locator("#password"), PASSWORD);
  await glideClick(page, page.getByRole("button", { name: "Create account" }));
  // enable_confirmations=false, so the session is granted and /dashboard
  // sends a new vendor to /onboarding.
  await page.waitForURL(/\/onboarding/, { timeout: 15000 });
}

async function nameStall(page) {
  await pause(page, 700);
  await slowType(page, page.locator("#name"), STALL);
  await glideClick(page, page.getByRole("button", { name: /Open my stall/ }));
  // Onboarding seeds a paused first booth with a sample menu and lands on its QR page.
  await page.waitForURL(/\/dashboard\/booths\/[0-9a-f-]{36}\/qr/i, {
    timeout: 15000,
  });
  await pause(page, 800);
  return page.url().match(/\/booths\/([0-9a-f-]{36})\//i)[1];
}

const tourPopover = (page) => page.locator(".driver-popover.qkit-tour");

/** Close a first-visit tour popover if one shows; it would swallow clicks. */
async function dismissTour(page) {
  const pop = tourPopover(page);
  try {
    await pop.waitFor({
      state: "visible",
      timeout: FAST.has(page) ? 3000 : 5000,
    });
  } catch {
    return;
  }
  await page.keyboard.press("Escape");
  await pop.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
}

/** Walk the dashboard's built-in tour to its own conclusion. */
async function walkTour(page) {
  const pop = tourPopover(page);
  try {
    await pop.waitFor({ state: "visible", timeout: 8000 });
  } catch {
    return;
  }
  const nextBtn = page.locator(".driver-popover-next-btn");
  // Up to 5 steps (3 on the phone viewport); the final "Next" is "Done".
  for (let i = 0; i < 5; i++) {
    await beat(680);
    if (!(await nextBtn.isVisible().catch(() => false))) break;
    await glideClick(page, nextBtn);
  }
  if (await pop.isVisible().catch(() => false)) {
    await page.keyboard.press("Escape");
  }
  await pop.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
  await beat(450);
}

async function addOptionGroup(page, card, gi, g) {
  await glideClick(
    page,
    card.getByRole("button", { name: /Add option group/ }),
  );
  await pause(page, 200);
  const nameField = card.getByPlaceholder(/Group name/).nth(gi);
  await center(page, nameField);
  await slowType(page, nameField, g.group, 40);
  const choices = card.getByPlaceholder(/^Choice/);
  // A new group starts with one empty choice; earlier groups' choices come first.
  const base = await choices.count();
  await slowType(page, choices.nth(base - 1), g.choices[0], 40);
  for (let ci = 1; ci < g.choices.length; ci++) {
    await glideClick(
      page,
      card.getByRole("button", { name: /Add choice/ }).nth(gi),
    );
    await pause(page, 120);
    await choices.nth(base - 1 + ci).fill(g.choices[ci]);
    await pause(page, 170);
  }
  await pause(page, 300);
}

async function addMenuItem(page, item) {
  // The bottom "Add item" button (present once there is at least one item)
  // keeps the view put; with 0 items only the top one exists, so .last()
  // resolves to it either way.
  await glideClick(page, page.getByRole("button", { name: /Add item/ }).last());
  await pause(page, 150);
  const card = page
    .locator("div.bg-card", { has: page.getByPlaceholder("Item name") })
    .last();
  await center(page, card.getByPlaceholder("Item name"));
  await slowType(page, card.getByPlaceholder("Item name"), item.name, 45);
  if (!item.groups) return;
  await glideClick(page, card.getByRole("button", { name: /Customization/ }));
  await pause(page, 250);
  for (const [gi, g] of item.groups.entries()) {
    await addOptionGroup(page, card, gi, g);
  }
}

/**
 * Create a booth with a menu through the real form. `viaLink` clicks the
 * dashboard's "Add your first booth" so the cursor leads into the page.
 * Ends on the booth's QR page. Returns the new booth's id.
 */
async function createBooth(page, opts = {}) {
  const name = opts.name ?? STALL;
  const items = opts.items ?? ITEMS;
  if (opts.viaLink) {
    await glideClick(
      page,
      page.getByRole("link", { name: /Add your first booth/ }),
    );
  } else {
    await page.goto(`${state.baseUrl}/dashboard/booths/new`, {
      waitUntil: "domcontentloaded",
    });
  }
  await page.waitForURL(/\/dashboard\/booths\/new/, { timeout: 15000 });
  await pause(page, 700);
  // The first-visit booths tour overlay opens on arrival and blocks typing.
  await dismissTour(page);
  await slowType(page, page.locator("#booth-name"), name);

  if (opts.arrival) {
    const hold = page.getByRole("switch", { name: "Hold prep until arrival" });
    await center(page, hold);
    await glideClick(page, hold);
  }

  await dismissTour(page);
  const save = page.getByRole("button", { name: /Save booth/ });
  await center(page, save);
  await glideClick(page, save);
  // A new booth only gets its menu editor after the first save, and saving the
  // menu lands on the booth's QR page.
  await page.waitForURL(/\/dashboard\/booths\/[0-9a-f-]{36}\/menu/i, {
    timeout: 15000,
  });
  const boothId = page
    .url()
    .match(/\/dashboard\/booths\/([0-9a-f-]{36})\/menu/i)?.[1];
  if (!boothId)
    throw new Error("Could not read the new booth id from the URL.");
  await dismissTour(page);
  await pause(page, 700);

  for (const item of items) await addMenuItem(page, item);
  await pause(page, 300);
  const saveMenu = page.getByRole("button", { name: "Save menu" });
  await center(page, saveMenu);
  await glideClick(page, saveMenu);
  await page.waitForURL(new RegExp(`/dashboard/booths/${boothId}/qr`), {
    timeout: 15000,
  });
  await pause(page, 900);
  return boothId;
}

/** Swap the onboarding sample menu for `items`, through the real editor. */
async function replaceMenu(page, boothId, items) {
  await page.goto(`${state.baseUrl}/dashboard/booths/${boothId}/menu`, {
    waitUntil: "domcontentloaded",
  });
  await pause(page, 800);
  await dismissTour(page);
  const actions = page.getByRole("button", { name: "More actions" });
  await actions
    .first()
    .waitFor({ timeout: 5000 })
    .catch(() => {});
  while ((await actions.count()) > 0) {
    await actions.first().click();
    await page.getByRole("menuitem", { name: "Remove" }).click();
    await pause(page, 150);
  }
  for (const item of items) await addMenuItem(page, item);
  await pause(page, 300);
  const saveMenu = page.getByRole("button", { name: "Save menu" });
  await center(page, saveMenu);
  await glideClick(page, saveMenu);
  await page.getByText(/^Menu saved/).waitFor();
}

/** Give every menu item a price, and optionally a per-item sold-out limit. */
async function editMenu(page, boothId, { prices = false, stock = {} } = {}) {
  await page.goto(`${state.baseUrl}/dashboard/booths/${boothId}/menu`, {
    waitUntil: "domcontentloaded",
  });
  await pause(page, 800);
  if (prices) {
    const fields = page.locator('[id^="menu-item-"][id$="-price"]');
    const items = await fields.count();
    for (let i = 0; i < items; i++) {
      await fields.nth(i).fill("4.50");
      await fields.nth(i).press("Tab");
    }
  }
  for (const [index, limit] of Object.entries(stock)) {
    const field = page.locator(`#menu-item-${index}-stock`);
    await center(page, field);
    await slowType(page, field, String(limit));
  }
  await glideClick(page, page.getByRole("button", { name: "Save menu" }));
  await page.getByText(/^Menu saved/).waitFor();
}

/**
 * Turn on "Take payment" for a booth. The PayNow details live in paykit, not
 * here, so the switch stays locked unless paykit holds a payment setup for the
 * demo vendor.
 */
async function enablePayment(page, boothId) {
  await page.goto(`${state.baseUrl}/dashboard/booths/${boothId}`, {
    waitUntil: "domcontentloaded",
  });
  await pause(page, 1000);
  const more = page.getByRole("button", { name: "More settings" });
  if ((await more.getAttribute("aria-expanded")) === "false") {
    await glideClick(page, more);
  }
  const take = page.getByRole("switch", {
    name: "Take payment for orders at this booth",
  });
  await center(page, take);
  if (await take.isDisabled()) {
    throw new Error(
      "Take payment is locked: paykit has no PayNow setup on file for the demo vendor (or is unreachable). Point NEXT_PUBLIC_PAYKIT_URL at a paykit that has one. See README.md.",
    );
  }
  if ((await take.getAttribute("aria-checked")) !== "true") {
    await glideClick(page, take);
    await pause(page, 450);
  }
  const save = page.getByRole("button", { name: /Save booth/ });
  await center(page, save);
  await glideClick(page, save);
  await page.waitForURL(/\/dashboard\/booths$/, { timeout: 15000 });
  await pause(page, 900);
}

/**
 * A customer orders from the booth page. `after` says where the order should
 * land: "status" (numbered status page), "pay" (sent off to paykit's page) or
 * "form" (stop with the checkout sheet's Place order tapped, no wait).
 */
async function customerOrder(page, boothId, opts) {
  const { name, after = "status", plainIndex = 0, tight = false } = opts;
  const wait = (p, ms) => pause(p, tight ? ms / 2 : ms);
  const boothUrl = `${state.baseUrl}/order/${boothId}`;
  if (new URL(page.url()).pathname !== `/order/${boothId}`) {
    await page.goto(boothUrl, { waitUntil: "domcontentloaded" });
  }
  await wait(page, 1100);
  if (opts.customize) {
    // The customizable item shows "Customize" and opens the options sheet.
    await glideClick(page, page.getByRole("button", { name: "Customize" }));
    await wait(page, 700);
    // Single-select choices render as a radiogroup (item-customizer.tsx), so
    // the accessible role is "radio", not "button".
    for (const choice of opts.customize) {
      await glideClick(page, page.getByRole("radio", { name: choice }));
      await wait(page, 500);
    }
    await glideClick(page, page.getByRole("button", { name: /Add to order/ }));
  } else {
    await glideClick(
      page,
      page.getByRole("button", { name: "Add", exact: true }).nth(plainIndex),
    );
  }
  await wait(page, 600);
  // The sticky bar is a checkout trigger: it opens a sheet holding the name
  // field and the real submit.
  await glideClick(page, page.getByRole("button", { name: /Continue/ }));
  await wait(page, 700);
  const sheet = page.getByRole("dialog");
  await slowType(page, sheet.locator("#customerName"), name);
  if (opts.beforePlace) await opts.beforePlace(sheet);
  await glideClick(page, sheet.getByRole("button", { name: /Place order/ }));
  if (after === "status") {
    const landed = () =>
      page.waitForURL(new RegExp(`/order/${boothId}/\\d+`), {
        timeout: 15000,
      });
    if (opts.cutLoad) {
      await offCamera(async () => {
        await landed();
        await settled(page);
        await page.waitForTimeout(600);
      });
    } else await landed();
  } else if (after === "pay") {
    await page.waitForURL((u) => !u.href.startsWith(state.baseUrl), {
      timeout: 20000,
    });
  }
  await wait(page, 1000);
}

// 1x1 transparent PNG, standing in for a payment screenshot.
const PROOF_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVQI12P4DwABAQEAG7buVgAAAABJRU5ErkJggg==",
  "base64",
);

/** On paykit's pay page: attach a screenshot if it offers one, then claim. */
async function payOnPaykit(page, boothId, { withProof = true } = {}) {
  assertLoopback(page.url());
  await pause(page, 900);
  const upload = page.locator('input[type="file"]');
  if (withProof && (await upload.count()) > 0) {
    await upload.first().setInputFiles({
      name: "demo-proof.png",
      mimeType: "image/png",
      buffer: PROOF_PNG,
    });
    await beat(700);
  }
  const paid = page.getByRole("button", { name: /i.?ve paid/i });
  await paid.waitFor({ timeout: 10000 });
  await center(page, paid);
  await beat(1200);
  await glideClick(page, paid);
  await page.waitForURL(new RegExp(`/order/${boothId}/\\d+\\?t=`), {
    timeout: 20000,
  });
  await page.getByText(/payment sent/i).waitFor({ timeout: 10000 });
  await beat(900);
}

// Vendor board helpers -----------------------------------------------------

const ACTION = /Mark paid & start|Start now|Mark Ready|Mark Picked Up|Undo/;

/** The ticket for a customer: the innermost block holding their name and an action. */
function ticket(page, name) {
  return page
    .locator("div")
    .filter({ hasText: name })
    .filter({ has: page.getByRole("button", { name: ACTION }) })
    .last();
}

async function openBoard(page) {
  await page.goto(`${state.baseUrl}/dashboard`, {
    waitUntil: "domcontentloaded",
  });
  await page
    .getByRole("button", { name: "New order" })
    .waitFor({ timeout: 30000 });
  await dismissTour(page);
  await pause(page, 900);
  const entry = state.videos.find((v) => v.page === page);
  if (entry && state.mode === "split") entry.readyMs = now();
}

/** On a phone only one of Incoming/Accepted shows; flip to the one with this ticket. */
async function revealTicket(page, name) {
  const heading = ticket(page, name).getByText(name, { exact: true }).first();
  const tabs = page
    .getByRole("group", { name: "Which orders to show" })
    .getByRole("button");
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await heading.isVisible()) return;
    const count = await tabs.count();
    for (let i = 0; i < count; i++) {
      await tabs.nth(i).click();
      const shown = await heading
        .waitFor({ state: "visible", timeout: 1500 })
        .then(
          () => true,
          () => false,
        );
      if (shown) return;
    }
    await pause(page, 500);
  }
  throw new Error(`Ticket for ${name} never appeared on the board`);
}

/** Flip the phone's Incoming/Preparing/Ready tab; a no-op where the tabs don't exist. */
async function showTab(page, label) {
  const tab = page
    .getByRole("group", { name: "Which orders to show" })
    .getByRole("button", { name: label });
  if (await tab.count()) await glideClick(page, tab);
  await pause(page, 400);
}

async function tapTicket(page, name, label) {
  const button = ticket(page, name).getByRole("button", { name: label });
  // The board can fall back to the Incoming tab after a status refresh, so
  // reveal again until the action button is on screen.
  for (let attempt = 0; attempt < 6; attempt++) {
    await revealTicket(page, name);
    const ready = await button
      .waitFor({ state: "visible", timeout: 4000 })
      .then(
        () => true,
        () => false,
      );
    if (ready) break;
  }
  await button.waitFor({ state: "visible", timeout: 10000 });
  await center(page, button);
  await glideClick(page, button);
}

/** Start, ready and hand over one order. "Undo" holds the next button back a few seconds. */
async function fulfil(page, name, { start = true } = {}) {
  if (start) await tapTicket(page, name, /Start now/);
  await tapTicket(page, name, "Mark Ready");
  await tapTicket(page, name, "Mark Picked Up");
}

// Seeding ------------------------------------------------------------------

function grantQkitTier() {
  runDemoSql("grant-qkit-tier.sql");
}

/**
 * Run a SQL file against the loopback Postgres. Windows has no host psql, so
 * it falls back to the db container's own, which ignores the url for the
 * connection but still needs it set as the loopback guard.
 */
function runDemoSql(file) {
  const dbUrl = localDemoDbUrl(process.env.DEMO_DB_URL);
  const base = ["-v", "ON_ERROR_STOP=1"];
  const sqlPath = path.join(HERE, file);
  let res = spawnSync("psql", [dbUrl, ...base, "-f", sqlPath], {
    stdio: "inherit",
  });
  if (res.error?.code === "ENOENT") {
    res = spawnSync(
      "docker",
      [
        "exec",
        "-i",
        process.env.DEMO_DB_CONTAINER ?? "supabase_db_qkit",
        "psql",
        "-U",
        "postgres",
        ...base,
      ],
      {
        input: fs.readFileSync(sqlPath),
        stdio: ["pipe", "inherit", "inherit"],
      },
    );
  }
  if (res.status !== 0) throw new Error(`psql failed running ${file}`);
}

/** Turn on "Hold prep until arrival" for an existing booth (the onboarding booth has no form pass of its own). */
async function holdUntilArrival(page, boothId) {
  await page.goto(`${state.baseUrl}/dashboard/booths/${boothId}`, {
    waitUntil: "domcontentloaded",
  });
  await dismissTour(page);
  const hold = page.getByRole("switch", { name: "Hold prep until arrival" });
  if (!(await hold.isVisible())) {
    await page.getByRole("button", { name: "More settings" }).click();
  }
  await hold.click();
  await page.getByRole("button", { name: /Save booth/ }).click();
  await page.waitForURL((u) => !u.pathname.endsWith(boothId), {
    timeout: 15000,
  });
}

/**
 * Unrecorded prerequisite: sign up, name the stall, create the booth(s) and
 * return the vendor's session plus the booth ids, so a scene's clip starts on
 * the interesting part.
 */
async function seedVendor(browser, scene, opts = {}) {
  const { context, page } = await openFast(browser);
  await signUp(page);
  const seededId = await nameStall(page);
  await dismissTour(page);
  if (scene.pro) grantQkitTier();
  const open = page.getByRole("button", {
    name: /^Open(ing\.\.\.| for orders)/,
  });
  await open.click();
  await open.waitFor({ state: "detached", timeout: 15000 });

  const boothIds = [seededId];
  const names = (opts.booths ?? [STALL]).slice(1);
  for (const name of names) {
    const id = await createBooth(page, {
      name,
      items: opts.items ?? ITEMS,
      arrival: opts.arrival,
    });
    boothIds.push(id);
  }
  if (opts.firstMenu) await replaceMenu(page, boothIds[0], opts.firstMenu);
  if (opts.arrival) await holdUntilArrival(page, boothIds[0]);
  if (opts.prices) await editMenu(page, boothIds[0], { prices: true });
  if (opts.payment) await enablePayment(page, boothIds[0]);
  const storageState = await context.storageState();
  await context.close();
  return { boothIds, boothId: boothIds[0], storageState };
}

/** Place a customer's order from a throwaway phone, unrecorded. */
async function backgroundOrder(browser, boothId, name, opts = {}) {
  const { context, page } = await openFast(browser);
  try {
    await customerOrder(page, boothId, { name, ...opts });
  } finally {
    await context.close();
  }
}

// Scenes -------------------------------------------------------------------
// Each receives {browser, scene, dir}; captions come from the registry.

async function tourScene({ browser, scene, dir }) {
  const C = scene.captions;
  const page = await openRecorded(browser, dir, "main");
  let boothId;

  await step(C.signup, () => signUp(page));
  await step(C.stall, () => nameStall(page));
  await step(C.guide, () => walkTour(page));
  await step(C.menu, async () => {
    boothId = await createBooth(page, { viaLink: true });
  });

  // Saving the menu already landed on the QR page.
  await step(C.qr, () => beat(2000));

  await step(C.order, () =>
    customerOrder(page, boothId, { name: CUSTOMER, customize: ["Soy"] }),
  );

  // This whole order ran with no payment configured: the pure-queue flow.
  await step(C.live, async () => {
    await openBoard(page);
    await beat(1500);
    // A walk-in orders from a second, unrecorded phone; the ticket pops in
    // live through the real realtime subscription.
    await backgroundOrder(browser, boothId, WALK_IN, { plainIndex: 0 });
    await revealTicket(page, WALK_IN);
    markPop();
    await beat(900);
    await tapTicket(page, WALK_IN, /Start now/);
    await tapTicket(page, WALK_IN, "Mark Ready");
    await beat(1100);
  });

  await step(C.payment, async () => {
    await enablePayment(page, boothId);
    await editMenu(page, boothId, { prices: true });
  });

  await step(C.pay, async () => {
    await customerOrder(page, boothId, {
      name: PAYING_CUSTOMER,
      plainIndex: 0,
      after: "pay",
    });
    await payOnPaykit(page, boothId);
  });

  await step(C.confirm, async () => {
    await openBoard(page);
    await beat(1100);
    await tapTicket(page, PAYING_CUSTOMER, /Mark paid & start/);
    await beat(900);
  });

  await step(C.fulfil, async () => {
    await tapTicket(page, PAYING_CUSTOMER, "Mark Ready");
    await tapTicket(page, PAYING_CUSTOMER, "Mark Picked Up");
    await beat(1300);
  });
}

async function setupScene({ browser, scene, dir }) {
  const C = scene.captions;
  // The vendor is already signed in with a named stall: sign-up and onboarding
  // are not the story of "live in 5 minutes", so they run unrecorded.
  const seed = await openFast(browser);
  await signUp(seed.page);
  await nameStall(seed.page);
  await dismissTour(seed.page);
  // First-visit tours are remembered per browser; visiting these pages here
  // keeps their popovers out of the recorded clip.
  for (const route of ["/dashboard/booths", "/dashboard/booths/new"]) {
    await seed.page.goto(`${state.baseUrl}${route}`, {
      waitUntil: "domcontentloaded",
    });
    await dismissTour(seed.page);
  }
  const storageState = await seed.context.storageState();
  await seed.context.close();

  const page = await openRecorded(browser, dir, "main", {
    storageState,
    hideToasts: true,
  });
  await page.goto(`${state.baseUrl}/dashboard`, {
    waitUntil: "domcontentloaded",
  });
  await page.getByRole("link", { name: /Add your first booth/ }).waitFor();
  // The dashboard tour can mount a moment after the page settles; it would
  // swallow the first click.
  await beat(900);
  if (await tourPopover(page).isVisible()) await dismissTour(page);
  const first = state.videos.find((v) => v.page === page);
  if (first) first.readyMs = now();
  await beat(400);

  let boothId = "";
  await step(C.booth, async () => {
    await glideClick(
      page,
      page.getByRole("link", { name: /Add your first booth/ }),
    );
    await offCamera(async () => {
      await page.waitForURL(/\/dashboard\/booths\/new/, { timeout: 15000 });
      await page.locator("#booth-name").waitFor();
      await settled(page);
    });
    await pause(page, 700);
    if (await tourPopover(page).isVisible()) await dismissTour(page);
    await slowType(page, page.locator("#booth-name"), STALL);
    const save = page.getByRole("button", { name: /Save booth/ });
    await center(page, save);
    await glideClick(page, save);
    await offCamera(async () => {
      await page.waitForURL(/\/dashboard\/booths\/[0-9a-f-]{36}\/menu/i, {
        timeout: 15000,
      });
      await page
        .getByRole("button", { name: "Start with a sample menu" })
        .waitFor();
      await settled(page);
    });
    boothId =
      page.url().match(/\/dashboard\/booths\/([0-9a-f-]{36})\/menu/i)?.[1] ??
      "";
    if (!boothId)
      throw new Error("Could not read the new booth id from the URL.");
    await pause(page, 600);
    if (await tourPopover(page).isVisible()) await dismissTour(page);
    await pause(page, 600);
  });
  await step(C.sample, async () => {
    await glideClick(
      page,
      page.getByRole("button", { name: "Start with a sample menu" }),
    );
    await page
      .getByRole("button", { name: "Start with a sample menu" })
      .waitFor({ state: "hidden", timeout: 15000 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await pause(page, 4200);
    await scrollPage(page, 260);
    await pause(page, 3200);
    // The save and its load belong to this caption: "Go live" must only show
    // once the Go live card itself is on screen.
    const saveMenu = page.getByRole("button", { name: "Save menu" });
    await center(page, saveMenu);
    await glideClick(page, saveMenu);
    await offCamera(async () => {
      await page.waitForURL(new RegExp(`/dashboard/booths/${boothId}/qr`), {
        timeout: 15000,
      });
      const card = page.getByRole("region", { name: "Go live" });
      await card.waitFor();
      // The payment row streams in after a "Checking payment..." placeholder.
      await card.getByText("Checking payment...").waitFor({ state: "hidden" });
      await settled(page);
    });
  });
  await step(C.golive, () => pause(page, 5200));
  // Placed in the background while the QR is on screen, so the clip never waits on it.
  const ordered = backgroundOrder(browser, boothId, CUSTOMER);
  await step(C.qr, async () => {
    await scrollPage(page, 420);
    await pause(page, 2200);
  });

  let popped;
  await step(C.order, async () => {
    popped = ticket(page, CUSTOMER);
    // The board route shows a loading skeleton while it renders; that beat is
    // cut so the clip goes from the QR straight to the live board.
    await offCamera(async () => {
      await ordered;
      await page.goto(`${state.baseUrl}/dashboard`, {
        waitUntil: "domcontentloaded",
      });
      await popped.waitFor({ state: "attached", timeout: 30000 });
      await revealTicket(page, CUSTOMER);
      await settled(page);
      await beat(400);
    });
    markPop();
    await pause(page, 2600);
  });
  console.log(
    `Recorded flow, real elapsed (DEMO_SPEED=${SPEED}): ${((state.steps.at(-1).endMs - state.steps[0].startMs) / 1000).toFixed(1)}s`,
  );
}

async function livePopScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene);
  const phone = await openCustomer(browser, dir, seed.boothId);
  const board = await openRecorded(browser, dir, "vendor", {
    storageState: seed.storageState,
  });
  await openBoard(board);

  await step(C.open, async () => {
    await phone.goto(`${state.baseUrl}/order/${seed.boothId}`, {
      waitUntil: "domcontentloaded",
    });
    await beat(1400);
  });
  await step(C.pick, async () => {
    await glideClick(
      phone,
      phone.getByRole("button", { name: "Add", exact: true }).first(),
    );
    await beat(700);
  });
  // The ticket lands on the board before the customer's page navigates, so
  // the chime is stamped when it attaches, not when the next step starts.
  let popped;
  await step(C.order, async () => {
    await glideClick(phone, phone.getByRole("button", { name: /Continue/ }));
    await beat(700);
    const sheet = phone.getByRole("dialog");
    await slowType(phone, sheet.locator("#customerName"), CUSTOMER);
    popped = ticket(board, CUSTOMER)
      .waitFor({ state: "attached", timeout: 30000 })
      .then(markPop);
    await glideClick(phone, sheet.getByRole("button", { name: /Place order/ }));
    await phone.waitForURL(new RegExp(`/order/${seed.boothId}/\\d+`), {
      timeout: 15000,
    });
  });
  await step(C.pop, async () => {
    await popped;
    await revealTicket(board, CUSTOMER);
    await beat(2600);
  });
}

async function paynowScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene, {
    prices: true,
    payment: true,
  });
  const phone = await openCustomer(browser, dir, seed.boothId);
  const board = await openRecorded(browser, dir, "vendor", {
    storageState: seed.storageState,
  });
  await openBoard(board);

  await step(C.pay, async () => {
    await customerOrder(phone, seed.boothId, {
      name: PAYING_CUSTOMER,
      after: "pay",
    });
    await beat(1800);
  });
  await step(C.proof, () => payOnPaykit(phone, seed.boothId));
  await step(C.tap, async () => {
    await revealTicket(board, PAYING_CUSTOMER);
    markPop();
    await beat(900);
    await tapTicket(board, PAYING_CUSTOMER, /Mark paid & start/);
    await beat(2200);
  });
}

async function introScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene, {
    prices: true,
    payment: true,
  });
  const phone = await openCustomer(browser, dir, seed.boothId);
  const board = await openRecorded(browser, dir, "vendor", {
    storageState: seed.storageState,
  });
  await openBoard(board);

  await step(C.order, async () => {
    await customerOrder(phone, seed.boothId, {
      name: PAYING_CUSTOMER,
      after: "pay",
    });
    await beat(1200);
  });
  await step(C.pay, () => payOnPaykit(phone, seed.boothId));
  await step(C.board, async () => {
    await revealTicket(board, PAYING_CUSTOMER);
    markPop();
    await beat(2800);
  });
  await step(C.confirm, async () => {
    await tapTicket(board, PAYING_CUSTOMER, /Mark paid & start/);
    await beat(2200);
  });
  await step(C.ready, async () => {
    await tapTicket(board, PAYING_CUSTOMER, "Mark Ready");
    await phone.getByText("It's ready").first().waitFor({ timeout: 40000 });
    await beat(2600);
  });
  await step(C.built, () => beat(2600));
}

const RUSH_NAMES = [CUSTOMER, WALK_IN, "Dina", "Aisha"];

/** An unrecorded phone with the checkout sheet filled in, ready to tap Place order. */
async function primeOrder(browser, boothId, name, itemIndex) {
  const { context, page } = await openFast(browser);
  await page.goto(`${state.baseUrl}/order/${boothId}`, {
    waitUntil: "domcontentloaded",
  });
  await page
    .getByRole("button", { name: "Add", exact: true })
    .nth(itemIndex)
    .click();
  await page.getByRole("button", { name: /Continue/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.locator("#customerName").fill(name);
  const place = sheet.getByRole("button", { name: /Place order/ });
  return {
    place: async () => {
      await place.click();
      await page.waitForURL(new RegExp(`/order/${boothId}/\\d+`), {
        timeout: 15000,
      });
      await context.close();
    },
  };
}

async function rushScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene, { items: PLAIN_ITEMS });
  const primed = [];
  for (const [i, name] of RUSH_NAMES.entries()) {
    primed.push(await primeOrder(browser, seed.boothId, name, i % 2));
  }
  const board = await openRecorded(browser, dir, "main", {
    storageState: seed.storageState,
    hideToasts: true,
  });
  await offCamera(async () => {
    await openBoard(board);
    await settled(board);
  });
  const first = state.videos.find((v) => v.page === board);
  if (first) first.readyMs = now() + RECORDING_LAG_MS;

  const [a, b] = RUSH_NAMES;
  await step(C.land, async () => {
    await beat(250);
    const arrivals = primed.map((p, i) => {
      const arrived = ticket(board, RUSH_NAMES[i])
        .waitFor({ state: "attached", timeout: 30000 })
        .then(i === 0 ? markPop : () => {});
      return { arrived, placed: p.place() };
    });
    for (const o of arrivals) {
      await o.arrived;
      await beat(150);
    }
    await Promise.all(arrivals.map((o) => o.placed));
    await beat(300);
  });
  // The Undo window holds each next button back; cut that wait out of the clip.
  const tap = async (name, label) => {
    await offCamera(() =>
      ticket(board, name)
        .getByRole("button", { name: label })
        .waitFor({ state: "attached", timeout: 8000 })
        .catch(() => {}),
    );
    await tapTicket(board, name, label);
  };
  await step(C.work, async () => {
    await tap(a, /Start now/);
    await tap(b, /Start now/);
    await showTab(board, /^Preparing/);
    await tap(a, "Mark Ready");
    await showTab(board, /^Ready/);
    await tap(a, "Mark Picked Up");
    await beat(300);
  });
}

async function soldOutFreeScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene, { items: PLAIN_ITEMS });
  const page = await openRecorded(browser, dir, "main", {
    storageState: seed.storageState,
    hideToasts: true,
  });
  await offCamera(async () => {
    await openBoard(page);
    await settled(page);
  });
  const first = state.videos.find((v) => v.page === page);
  if (first) first.readyMs = now() + RECORDING_LAG_MS;

  await step(C.mark, async () => {
    await glideClick(page, page.getByRole("button", { name: "New order" }));
    await beat(1800);
    const dialog = page.getByRole("dialog");
    await glideClick(
      page,
      dialog.getByRole("button", { name: "Mark sold out" }).first(),
    );
    await dialog.getByText("Sold out").first().waitFor({ timeout: 15000 });
    await beat(3800);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden", timeout: 10000 });
  });
  await step(C.menu, async () => {
    await offCamera(async () => {
      await page.goto(`${state.baseUrl}/order/${seed.boothId}`, {
        waitUntil: "domcontentloaded",
      });
      await page.getByText("Sold out").first().waitFor({ timeout: 15000 });
      await settled(page);
      await page.waitForTimeout(600);
    });
    await beat(4200);
  });
}

async function statusScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene);
  // Two orders already waiting, so the customer sees a real queue position.
  await backgroundOrder(browser, seed.boothId, "Marcus");
  await backgroundOrder(browser, seed.boothId, "Dina");
  const phone = await openCustomer(browser, dir, seed.boothId);
  const board = await openRecorded(browser, dir, "vendor", {
    storageState: seed.storageState,
  });
  await openBoard(board);

  await step(C.queue, async () => {
    await customerOrder(phone, seed.boothId, { name: CUSTOMER });
    await phone
      .getByText(/orders? ahead of you/)
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => {});
    await beat(2200);
  });
  await step(C.ready, async () => {
    await tapTicket(board, CUSTOMER, /Start now/);
    await beat(800);
    await tapTicket(board, CUSTOMER, "Mark Ready");
    await beat(600);
  });
  await step(C.seen, async () => {
    // The status page polls, so it turns over on its own.
    await phone.getByText("It's ready").first().waitFor({ timeout: 40000 });
    markPop();
    await beat(2400);
  });
}

async function tvScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene);
  const vendor = await openFast(browser, seed.storageState);
  await backgroundOrder(browser, seed.boothId, "Marcus");
  await backgroundOrder(browser, seed.boothId, "Dina");
  await openBoard(vendor.page);
  await tapTicket(vendor.page, "Marcus", /Start now/);
  await tapTicket(vendor.page, "Dina", /Start now/);

  const tv = await openRecorded(browser, dir, "main", { viewport: TV });
  await step(C.open, async () => {
    await tv.goto(`${state.baseUrl}/order/${seed.boothId}/display`, {
      waitUntil: "domcontentloaded",
    });
    await beat(1500);
  });
  await step(C.preparing, async () => {
    await tv
      .getByRole("heading", { name: "Preparing" })
      .waitFor({ timeout: 20000 });
    await beat(2500);
  });
  await step(C.ready, async () => {
    await tapTicket(vendor.page, "Marcus", "Mark Ready");
    // The screen polls, so give it a cycle to flip the order across.
    await beat(7000);
    markPop();
  });
  await vendor.context.close();
}

async function optionsScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene, { firstMenu: OPTION_ITEMS });
  const page = await openRecorded(browser, dir, "main", {
    storageState: seed.storageState,
  });
  await step(C.pick, () =>
    customerOrder(page, seed.boothId, {
      name: CUSTOMER,
      customize: ["Soy", "Less sugar"],
    }),
  );
  await step(C.ticket, async () => {
    await openBoard(page);
    await revealTicket(page, CUSTOMER);
    await center(page, ticket(page, CUSTOMER));
    markPop();
    await beat(2800);
  });
}

async function walkUpScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene);
  const phone = await openCustomer(browser, dir, seed.boothId);
  const board = await openRecorded(browser, dir, "vendor", {
    storageState: seed.storageState,
  });
  await openBoard(board);

  await step(C.qr, async () => {
    await customerOrder(phone, seed.boothId, { name: CUSTOMER });
    await revealTicket(board, CUSTOMER);
    markPop();
    await beat(1500);
  });
  await step(C.walkup, async () => {
    await glideClick(board, board.getByRole("button", { name: "New order" }));
    await beat(900);
    const dialog = board.getByRole("dialog");
    await glideClick(
      board,
      dialog.getByRole("button", { name: "Add", exact: true }).first(),
    );
    await slowType(board, dialog.locator("#walkup-customer-name"), WALK_IN);
    await glideClick(board, dialog.getByRole("button", { name: /^Add order/ }));
    await dialog.waitFor({ state: "hidden", timeout: 15000 });
  });
  await step(C.both, async () => {
    await revealTicket(board, WALK_IN);
    await beat(2200);
  });
}

async function batchScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene);
  for (let i = 0; i < CROWD.length; i += CROWD_PARALLEL) {
    await Promise.all(
      CROWD.slice(i, i + CROWD_PARALLEL).map((name) =>
        backgroundOrder(browser, seed.boothId, name),
      ),
    );
  }
  const page = await openRecorded(browser, dir, "main", {
    storageState: seed.storageState,
    hideToasts: true,
  });
  await offCamera(async () => {
    await openBoard(page);
    await page.getByText(CROWD.at(-1), { exact: true }).first().waitFor();
    await settled(page);
  });
  const first = state.videos.find((v) => v.page === page);
  if (first) first.readyMs = now() + RECORDING_LAG_MS;

  await step(C.busy, async () => {
    await page.getByText(CROWD.at(-1), { exact: true }).first().waitFor();
    await beat(2200);
  });
  await step(C.start, async () => {
    await glideClick(page, page.getByRole("button", { name: /^Start all/ }));
    await offCamera(async () => {
      await page
        .getByRole("button", { name: /^Incoming \(0\)/ })
        .waitFor({ timeout: BULK_WAIT_MS });
    });
    await beat(5000);
  });
  await step(C.ready, async () => {
    await showTab(page, /^Preparing/);
    await glideClick(
      page,
      page.getByRole("button", { name: /^Mark all \d+ ready/ }),
    );
    await offCamera(async () => {
      await page
        .getByRole("button", { name: /^Preparing \(0\)/ })
        .waitFor({ timeout: BULK_WAIT_MS });
    });
    // The emptied Preparing list says nothing about "Mark all ready"; the full
    // Ready list does.
    await showTab(page, /^Ready/);
    await beat(2400);
  });
  await step(C.pickup, async () => {
    await showTab(page, /^Ready/);
    await glideClick(
      page,
      page.getByRole("button", { name: "Select", exact: true }),
    );
    await beat(500);
    await glideClick(page, page.getByRole("button", { name: "Select all" }));
    await beat(600);
    const pickedUp = page.getByRole("button", { name: /^Mark \d+ Picked Up/ });
    await pickedUp.and(page.locator(":enabled")).waitFor();
    await glideClick(page, pickedUp);
    await offCamera(async () => {
      await page.getByText("All caught up").waitFor({ timeout: BULK_WAIT_MS });
    });
    await beat(1800);
  });
}

async function soldOutScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene, { items: PLAIN_ITEMS });
  const page = await openRecorded(browser, dir, "main", {
    storageState: seed.storageState,
  });
  await step(C.limit, () => editMenu(page, seed.boothId, { stock: { 0: 1 } }));
  await step(C.hit, () =>
    customerOrder(page, seed.boothId, { name: CUSTOMER, plainIndex: 0 }),
  );
  await step(C.menu, async () => {
    await page.goto(`${state.baseUrl}/order/${seed.boothId}`, {
      waitUntil: "domcontentloaded",
    });
    await page.getByText("Sold out").first().waitFor({ timeout: 15000 });
    await beat(2600);
  });
}

async function statsScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene, { prices: true });
  const vendor = await openFast(browser, seed.storageState);
  const names = ["Marcus", "Dina", "Eli", "Faye"];
  for (const name of names) {
    await backgroundOrder(browser, seed.boothId, name, {
      plainIndex: names.indexOf(name) % 2,
    });
  }
  await openBoard(vendor.page);
  for (const name of names) await fulfil(vendor.page, name);
  await vendor.context.close();

  const page = await openRecorded(browser, dir, "main", {
    storageState: seed.storageState,
  });
  await step(C.sells, async () => {
    await page.goto(`${state.baseUrl}/dashboard/stats`, {
      waitUntil: "domcontentloaded",
    });
    await beat(2200);
  });
  await step(C.busy, async () => {
    await scrollPage(page, 700);
    await scrollPage(page, 700);
    await beat(1200);
  });
}

async function multiBoothScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene, {
    booths: MULTI_BOOTHS,
    items: PLAIN_ITEMS,
  });
  const names = ["Marcus", "Dina", "Eli"];
  for (const [i, id] of seed.boothIds.entries()) {
    await backgroundOrder(browser, id, names[i]);
  }
  const page = await openRecorded(browser, dir, "main", {
    storageState: seed.storageState,
  });
  await step(C.board, async () => {
    await openBoard(page);
    await beat(2200);
  });
  await step(C.dots, async () => {
    await beat(1800);
  });
  await step(C.filter, async () => {
    await glideClick(
      page,
      page.getByRole("combobox", { name: "Filter by booth" }),
    );
    await beat(600);
    await glideClick(page, page.getByRole("option", { name: MULTI_BOOTHS[1] }));
    await beat(2200);
  });
}

async function imHereScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene, { arrival: true });
  const phone = await openCustomer(browser, dir, seed.boothId);
  const board = await openRecorded(browser, dir, "vendor", {
    storageState: seed.storageState,
  });
  await openBoard(board);

  await step(C.order, () =>
    customerOrder(phone, seed.boothId, { name: CUSTOMER }),
  );
  await step(C.hold, async () => {
    await revealTicket(board, CUSTOMER);
    await beat(2200);
  });
  await step(C.here, async () => {
    const here = phone.getByRole("button", { name: /I.m here/ });
    await center(phone, here);
    await beat(900);
    markPop();
    await glideClick(phone, here);
    await beat(1200);
  });
  await step(C.start, async () => {
    await revealTicket(board, CUSTOMER);
    await ticket(board, CUSTOMER)
      .getByRole("button", { name: "Mark Ready" })
      .waitFor({ state: "visible", timeout: 30000 });
    await beat(2200);
  });
}

const TOGGLE = /is (open|paused)\. Tap to (pause|resume)\./;

async function pauseScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene);
  const phoneOpening = openCustomer(browser, dir, seed.boothId);
  const board = await openRecorded(browser, dir, "vendor", {
    storageState: seed.storageState,
  });
  const [phone] = await Promise.all([phoneOpening, openBoard(board)]);
  const toggle = board.getByRole("button", { name: TOGGLE });
  const reload = async () => {
    await phone.reload({ waitUntil: "domcontentloaded" });
    await settled(phone);
  };

  await step(C.pause, async () => {
    await beat(500);
    await glideClick(board, toggle);
    await board
      .getByRole("button", { name: /is paused\. Tap to resume\./ })
      .waitFor({ timeout: 15000 });
    await beat(800);
  });
  await step(C.paused, async () => {
    await reload();
    await phone
      .getByRole("button", { name: "Add", exact: true })
      .first()
      .waitFor({ state: "detached", timeout: 15000 });
    await beat(1800);
  });
  await step(C.resume, async () => {
    await glideClick(board, toggle);
    await board
      .getByRole("button", { name: /is open\. Tap to pause\./ })
      .waitFor({ timeout: 15000 });
    await beat(400);
    await reload();
    const add = phone.getByRole("button", { name: "Add", exact: true }).first();
    await add.waitFor({ timeout: 15000 });
    await glideClick(phone, add);
    await beat(1400);
  });
}

async function twoPhonesScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene, { items: PLAIN_ITEMS });
  for (const name of RUSH_NAMES) {
    await backgroundOrder(browser, seed.boothId, name);
  }
  const a = await openRecorded(browser, dir, "phone-a", {
    storageState: seed.storageState,
    hideToasts: true,
  });
  const b = await openRecorded(browser, dir, "phone-b", {
    storageState: seed.storageState,
    hideToasts: true,
  });
  await Promise.all([openBoard(a), openBoard(b)]);
  const [first] = RUSH_NAMES;

  await step(C.same, async () => {
    await revealTicket(a, first);
    await revealTicket(b, first);
    for (const page of [a, b]) {
      await center(
        page,
        ticket(page, first).getByRole("button", { name: /Start now/ }),
      );
    }
    await beat(1800);
  });
  await step(C.start, async () => {
    await tapTicket(a, first, /Start now/);
    await beat(1200);
  });
  await step(C.live, async () => {
    await showTab(b, /^Preparing/);
    await ticket(b, first).waitFor({ state: "visible", timeout: 15000 });
    await beat(2200);
  });
}

async function cashOnlyScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene, { prices: true });
  const phoneOpening = openCustomer(browser, dir, seed.boothId);
  const board = await openRecorded(browser, dir, "vendor", {
    storageState: seed.storageState,
  });
  const [phone] = await Promise.all([phoneOpening, openBoard(board)]);

  await step(C.off, async () => {
    const skip = board
      .getByRole("button", { name: /Skip, take payment at the counter/ })
      .first();
    await skip.waitFor({ timeout: 15000 });
    await beat(300);
    await glideClick(board, skip);
    await beat(800);
  });
  await step(C.order, async () => {
    await customerOrder(phone, seed.boothId, {
      name: CUSTOMER,
      tight: true,
      beforePlace: async (sheet) => {
        await sheet.getByText(/Pay at the counter/).waitFor({ timeout: 10000 });
        await beat(900);
      },
    });
  });
  await step(C.board, async () => {
    await revealTicket(board, CUSTOMER);
    markPop();
    await beat(1200);
  });
}

// The footer needs social links on the booth (seeded by SQL, unrecorded) and
// the Telegram link needs a merqo to hand out a connect token, so this scene
// expects `pnpm demo:merqo` and a dev server started with its env (README).
async function comeBackScene({ browser, scene, dir }) {
  const C = scene.captions;
  const seed = await seedVendor(browser, scene);
  runDemoSql("seed-socials.sql");
  const page = await openRecorded(browser, dir, "main", { hideToasts: true });
  await offCamera(async () => {
    await page.waitForTimeout(400);
    await page.goto(`${state.baseUrl}/order/${seed.boothId}`, {
      waitUntil: "domcontentloaded",
    });
    await page
      .getByRole("button", { name: "Add", exact: true })
      .first()
      .waitFor();
    await settled(page);
    await page.waitForTimeout(600);
  });
  const first = state.videos.find((v) => v.page === page);
  if (first) first.readyMs = now() + RECORDING_LAG_MS;

  await step(C.order, async () => {
    await customerOrder(page, seed.boothId, {
      name: CUSTOMER,
      cutLoad: true,
    });
  });
  await step(C.footer, async () => {
    await beat(800);
    const follow = page.getByText(/^Follow /).first();
    await follow.waitFor({ timeout: 15000 });
    await center(page, follow);
    await beat(2200);
  });
  await step(C.telegram, async () => {
    // A held beat before the jump, so the scroll to the Telegram link reads as
    // a deliberate move rather than a cut.
    await beat(900);
    const link = page.getByText(/Get notified on Telegram/).first();
    await link.waitFor({ timeout: 15000 });
    await link.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "smooth" }),
    );
    await beat(1100);
    await beat(2400);
  });

  await step(C.reorder, async () => {
    await offCamera(async () => {
      const vendor = await openFast(browser, seed.storageState);
      await openBoard(vendor.page);
      await fulfil(vendor.page, CUSTOMER);
      await vendor.context.close();
    });
    const again = page.getByRole("button", {
      name: /Reorder these items|Order this again/,
    });
    // The recording lags the scene clock, so a cut leaks its neighbours' loading
    // frames; showing the ready state first keeps the reload skeleton off screen.
    await page.getByText("It's ready").first().waitFor({ timeout: 15000 });
    await beat(2200);
    await offCamera(async () => {
      await page.reload({ waitUntil: "domcontentloaded" });
      await again.waitFor({ timeout: 15000 });
      await settled(page);
    });
    await center(page, again);
    await beat(900);
    await glideClick(page, again);
    await offCamera(async () => {
      await page.getByRole("button", { name: /Continue/ }).waitFor();
      await settled(page);
      await page.waitForTimeout(600);
    });
    await beat(2200);
  });
}

const RUNNERS = {
  tour: tourScene,
  setup: setupScene,
  "live-pop": livePopScene,
  paynow: paynowScene,
  intro: introScene,
  rush: rushScene,
  "sold-out-free": soldOutFreeScene,
  pause: pauseScene,
  "two-phones": twoPhonesScene,
  "cash-only": cashOnlyScene,
  status: statusScene,
  "tv-screen": tvScene,
  options: optionsScene,
  "walk-up": walkUpScene,
  batch: batchScene,
  "sold-out": soldOutScene,
  stats: statsScene,
  "multi-booth": multiBoothScene,
  "im-here": imHereScene,
  "come-back": comeBackScene,
};

// Run ----------------------------------------------------------------------

/** Close the recorded contexts and name each webm after its role. */
async function finishRecording(dir) {
  const out = [];
  if (state.cuts.length && state.videos.length !== 1)
    throw new Error("Off-camera cuts need a single-video scene.");
  for (const v of state.videos) {
    await v.context.close();
    const tmp = await v.page.video().path();
    let file = `${v.role}.webm`;
    fs.renameSync(tmp, path.join(dir, file));
    if (state.cuts.length) {
      file = path.basename(trimCuts(path.join(dir, file), v.startMs));
    }
    out.push({
      role: v.role,
      file,
      startMs: v.startMs,
      readyMs: state.cuts.length ? shiftMs(v.readyMs) : v.readyMs,
      viewport: v.viewport,
    });
  }
  return out;
}

function cleanSceneDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.error) throw new Error(args.error);
  if (args.list || args.help) {
    console.log(
      `Usage: record.mjs [--scene <name>] [--list]\n${formatSceneList()}`,
    );
    return;
  }
  const scene = resolveScene(args.scene);
  if (scene instanceof Error) throw scene;
  const run = RUNNERS[scene.name];
  if (!run) throw new Error(`No recorder for scene "${scene.name}"`);

  state.baseUrl = localDemoBaseUrl(process.env.DEMO_BASE_URL);
  if (scene.pro) localDemoDbUrl(process.env.DEMO_DB_URL);

  const dir = path.join(OUT, scene.name);
  cleanSceneDir(dir);

  // Headed by default (crisp cursor + real rendering); DEMO_HEADLESS=1 runs it
  // headless for validation. recordVideo captures either way.
  const browser = await chromium.launch({
    headless: process.env.DEMO_HEADLESS === "1",
    channel: process.env.DEMO_BROWSER_CHANNEL || undefined,
  });
  try {
    state.mode = scene.mode;
    state.maskPrices = scene.maskPrices === true;
    await run({ browser, scene, dir });
    const videos = await finishRecording(dir);
    fs.writeFileSync(
      path.join(dir, "steps.json"),
      JSON.stringify(
        {
          scene: scene.name,
          mode: scene.mode,
          hook: scene.hook,
          endLine: scene.endLine ?? null,
          popMs: shiftMs(state.popMs),
          videos,
          steps: state.steps.map((st) => ({
            ...st,
            startMs: shiftMs(st.startMs),
            endMs: shiftMs(st.endMs),
          })),
        },
        null,
        2,
      ),
    );
    console.log(`\n✓ Recorded ${videos.map((v) => v.file).join(", ")}`);
    console.log(`✓ ${state.steps.length} captioned beats, steps.json`);
    console.log(`Next: node scripts/demo/compose.mjs --scene ${scene.name}\n`);
  } catch (err) {
    for (const [i, context] of browser.contexts().entries()) {
      for (const [j, page] of context.pages().entries()) {
        const shot = path.join(dir, `failure-${i}-${j}.png`);
        await page.screenshot({ path: shot }).catch(() => {});
        console.error(`Failure screenshot: ${page.url()} -> ${shot}`);
      }
    }
    throw err;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("\n✗ Recording failed:", err.message);
  process.exit(1);
});
