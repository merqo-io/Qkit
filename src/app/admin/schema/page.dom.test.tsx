// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { requireAdmin, rpc } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/lib/admin/access", () => ({ requireAdmin }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({ rpc }),
}));

import AdminSchemaPage from "./page";

const PROBE = {
  tables: {},
  functions: [
    {
      name: "check_rate_limit",
      is_trigger: false,
      args: "p_key text",
      anon_execute: true,
      authenticated_execute: false,
    },
  ],
  enums: {},
  indexes: [],
  constraints: [],
  triggers: [],
  cron_jobs: null,
};

beforeEach(() => {
  requireAdmin.mockReset().mockResolvedValue({ user: { id: "admin" } });
  rpc.mockReset();
});

describe("admin schema page", () => {
  it("404s for a non-admin before touching the database", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(AdminSchemaPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("shows the summary, missing migrations and grant warnings", async () => {
    rpc.mockResolvedValue({ data: PROBE, error: null });
    render(await AdminSchemaPage());
    expect(rpc).toHaveBeenCalledWith("admin_schema_probe");
    expect(screen.getByText(/migrations look unapplied/)).toBeTruthy();
    expect(screen.getByText(/cannot be verified/)).toBeTruthy();
    expect(screen.getByText("Missing migrations")).toBeTruthy();
    const grant = screen.getByText(/check_rate_limit/);
    expect(grant.closest("li")?.className).toContain("wrap-anywhere");
    expect(screen.getByText(/anon can execute it but should not/)).toBeTruthy();
    expect(screen.getByText(/Environment:/)).toBeTruthy();
  });

  it("hides the raw database error and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({
      data: null,
      error: { code: "XX000", message: "secret db detail" },
    });
    render(await AdminSchemaPage());
    expect(screen.queryByText(/secret db detail/)).toBeNull();
    expect(screen.getByText(/schema probe failed/)).toBeTruthy();
    expect(log).toHaveBeenCalledWith(
      "admin schema probe failed:",
      "secret db detail",
    );
    log.mockRestore();
  });

  it("explains how to install the probe when it is missing", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "not found" },
    });
    render(await AdminSchemaPage());
    expect(
      screen.getByText(
        "Schema probe not installed. Apply migration 0145 in the SQL editor.",
      ),
    ).toBeTruthy();
  });

  const job = (name: string, over: object = {}) => ({
    name,
    schedule: "*/5 * * * *",
    active: true,
    last_run_status: "succeeded",
    last_run_at: new Date().toISOString(),
    last_success_at: new Date().toISOString(),
    heartbeat_at: null,
    ...over,
  });

  it("labels healthy scheduled jobs", async () => {
    rpc.mockResolvedValue({
      data: {
        ...PROBE,
        cron_health: [
          job("qkit-sweep-stale-orders"),
          job("qkit-payment-check", {
            heartbeat_at: new Date().toISOString(),
          }),
        ],
      },
      error: null,
    });
    render(await AdminSchemaPage());
    expect(screen.getByText("Scheduled jobs")).toBeTruthy();
    expect(screen.getAllByText("OK")).toHaveLength(2);
    expect(screen.getByText(/Last completed check: .* SGT/)).toBeTruthy();
    expect(screen.getAllByText("Missing")).toHaveLength(3);
  });

  it("labels a failed job", async () => {
    rpc.mockResolvedValue({
      data: {
        ...PROBE,
        cron_health: [
          job("qkit-sweep-stale-orders", {
            last_run_status: "failed",
            last_run_at: "2026-03-10T04:00:00.123456+00:00",
          }),
        ],
      },
      error: null,
    });
    render(await AdminSchemaPage());
    expect(screen.getByText("Last run failed")).toBeTruthy();
    expect(screen.getByText(/12:00:00 SGT \(failed\)/)).toBeTruthy();
  });

  it.each([
    [{}, /Apply migration 0157/],
    [{ cron_health: null }, /history could not be read/],
  ])("says job health is not available for %o", async (extra, message) => {
    rpc.mockResolvedValue({ data: { ...PROBE, ...extra }, error: null });
    render(await AdminSchemaPage());
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.getByText("Missing migrations")).toBeTruthy();
  });
});
