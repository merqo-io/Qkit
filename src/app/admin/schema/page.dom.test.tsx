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
    expect(screen.getByText("Missing migrations")).toBeTruthy();
    expect(screen.getByText(/check_rate_limit/)).toBeTruthy();
    expect(screen.getByText(/anon can execute it but should not/)).toBeTruthy();
    expect(screen.getByText(/Environment:/)).toBeTruthy();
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
});
