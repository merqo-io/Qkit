import { describe, expect, it } from "vitest";
import { ordersTourSteps, boothsTourSteps } from "./tour-steps";

describe("ordersTourSteps", () => {
  it("returns 6 steps on desktop, 5 on mobile (covers the full order lifecycle, walk-up orders, bump, and auto-clear, not just navigation)", () => {
    expect(ordersTourSteps(false)).toHaveLength(6);
    expect(ordersTourSteps(true)).toHaveLength(5);
  });

  it("anchors every step to a data-tour selector", () => {
    for (const mode of [false, true]) {
      for (const step of ordersTourSteps(mode)) {
        expect(step.element).toMatch(/^\[data-tour="[a-z-]+"\]$/);
        expect(step.title.length).toBeGreaterThan(0);
        expect(step.description.length).toBeGreaterThan(0);
      }
    }
  });

  it("opens on the order board and ends on the replay button in both modes", () => {
    for (const mode of [false, true]) {
      const steps = ordersTourSteps(mode);
      expect(steps[0].element).toBe('[data-tour="order-board"]');
      expect(steps[steps.length - 1].element).toBe('[data-tour="tour-replay"]');
    }
  });

  it("renders the real OrderStatusBadge markup for the example order, not a hand-copied color", () => {
    const description = ordersTourSteps(false)[0].description;
    expect(description).toContain("status-preparing");
    expect(description).not.toContain('class="tour-example-pill"');
  });

  it("covers the order lifecycle (accept/ready/pickup/payment), bump, and auto-clear before the walk-up-order step", () => {
    for (const mode of [false, true]) {
      const steps = ordersTourSteps(mode);
      expect(steps[0].description).toMatch(/Start now/);
      expect(steps[0].description).toMatch(/Mark Ready/);
      expect(steps[0].description).toMatch(/Mark Picked Up/);
      expect(steps[0].description).toMatch(/Review payment/);
      expect(steps[1].description).toMatch(/bump/i);
      expect(steps[1].description).toMatch(/auto-completes/i);
      expect(steps[2].element).toBe('[data-tour="new-order"]');
    }
  });

  it("desktop spotlights each nav landmark; mobile spotlights the menu instead", () => {
    const desktop = ordersTourSteps(false).map((s) => s.element);
    expect(desktop).toEqual([
      '[data-tour="order-board"]',
      '[data-tour="order-board"]',
      '[data-tour="new-order"]',
      '[data-tour="nav-insights"]',
      '[data-tour="nav-plan"]',
      '[data-tour="tour-replay"]',
    ]);

    const mobile = ordersTourSteps(true).map((s) => s.element);
    expect(mobile).toEqual([
      '[data-tour="order-board"]',
      '[data-tour="order-board"]',
      '[data-tour="new-order"]',
      '[data-tour="nav-menu"]',
      '[data-tour="tour-replay"]',
    ]);
    expect(mobile).not.toContain('[data-tour="nav-booths"]'); // hidden behind menu
  });
});

describe("tour guide link", () => {
  it("ends the orders tour by pointing at the user guide on both layouts", () => {
    for (const isMobile of [false, true]) {
      const steps = ordersTourSteps(isMobile);
      expect(steps[steps.length - 1].description).toContain(
        'href="/dashboard/help"',
      );
    }
  });
});

describe("tour and checklist split", () => {
  it("leaves setup instructions to the checklist", () => {
    for (const mode of [false, true]) {
      const steps = ordersTourSteps(mode);
      expect(steps.map((s) => s.title)).not.toContain("Start here: Booths");
      for (const step of steps) {
        expect(step.description).not.toMatch(/optional/i);
        expect(step.description).not.toMatch(/set up your stall/i);
      }
      expect(steps[steps.length - 1].description).toMatch(/setup checklist/i);
    }
  });
});

describe("boothsTourSteps", () => {
  it("returns a single step anchored on the always-present New booth control", () => {
    const steps = boothsTourSteps();
    expect(steps).toHaveLength(1);
    expect(steps[0].element).toBe('[data-tour="new-booth"]');
    expect(steps[0].title.length).toBeGreaterThan(0);
    expect(steps[0].description.length).toBeGreaterThan(0);
  });

  it("with a booth, drops the create-a-stall copy and points at the booth and checklist", () => {
    const [step] = boothsTourSteps({ hasBooth: true });
    expect(step.element).toBe('[data-tour="new-booth"]');
    expect(`${step.title} ${step.description}`).not.toMatch(
      /new booth|create/i,
    );
    expect(step.description).toMatch(/open it/i);
    expect(step.description).toMatch(/checklist/i);
  });

  it("keeps the create-a-stall copy when hasBooth is false", () => {
    expect(boothsTourSteps({ hasBooth: false })).toEqual(boothsTourSteps());
    expect(boothsTourSteps()[0].description).toMatch(/New booth/);
  });

  it("points at the setup checklist in under two sentences", () => {
    const description = boothsTourSteps()[0].description;
    expect(description).toMatch(/checklist/i);
    expect(description.split(/[.!?]\s/).length).toBeLessThanOrEqual(2);
  });
});
