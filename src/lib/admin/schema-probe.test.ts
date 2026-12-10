import { describe, expect, it } from "vitest";
import { environmentLabel, runSchemaProbe } from "@/lib/admin/schema-probe";

const VALID = {
  tables: {},
  functions: [],
  enums: {},
  indexes: [],
  constraints: [],
  triggers: [],
  cron_jobs: null,
};

describe("runSchemaProbe", () => {
  it("builds a report from a valid probe", async () => {
    const result = await runSchemaProbe(async () => ({
      data: VALID,
      error: null,
    }));
    expect(result.state).toBe("ok");
  });

  it("reports not installed for PGRST202", async () => {
    const result = await runSchemaProbe(async () => ({
      data: null,
      error: { code: "PGRST202", message: "x" },
    }));
    expect(result).toEqual({ state: "not_installed" });
  });

  it("reports not installed for a function-not-found message", async () => {
    const result = await runSchemaProbe(async () => ({
      data: null,
      error: {
        message: "Could not find the function qkit.admin_schema_probe",
      },
    }));
    expect(result).toEqual({ state: "not_installed" });
  });

  it("surfaces other errors", async () => {
    const result = await runSchemaProbe(async () => ({
      data: null,
      error: { code: "XX000", message: "boom" },
    }));
    expect(result).toEqual({ state: "error", message: "boom" });
  });

  it("rejects a malformed payload", async () => {
    const result = await runSchemaProbe(async () => ({
      data: { tables: 1 },
      error: null,
    }));
    expect(result.state).toBe("error");
  });
});

describe("environmentLabel", () => {
  it("names the deployment", () => {
    expect(environmentLabel("production")).toBe("Production");
    expect(environmentLabel("preview")).toBe("Staging (preview)");
    expect(environmentLabel(undefined)).toBe("Local");
  });
});
