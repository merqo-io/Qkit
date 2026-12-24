import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildSchemaReport,
  checkGrants,
  checkMigrations,
  parseSchemaProbe,
  type SchemaProbe,
} from "@/lib/admin/schema-check";
import {
  AUTHENTICATED_ONLY_RPCS,
  MIGRATION_EXPECTATIONS,
  PUBLIC_RPCS,
} from "@/lib/admin/schema-expectations";

const MIGRATIONS_DIR = join(process.cwd(), "supabase", "migrations");

function probe(overrides: Partial<SchemaProbe> = {}): SchemaProbe {
  return {
    tables: {},
    functions: [],
    enums: {},
    indexes: [],
    constraints: [],
    triggers: [],
    cron_jobs: [],
    ...overrides,
  };
}

function fn(name: string, anon: boolean, authenticated: boolean, args = "") {
  return {
    name,
    args,
    is_trigger: false,
    anon_execute: anon,
    authenticated_execute: authenticated,
  };
}

function statusOf(p: SchemaProbe, migration: string) {
  return checkMigrations(p).find((m) => m.migration === migration)?.status;
}

describe("migration expectations", () => {
  it("has an entry for every migration from 0100 onward", () => {
    const files = readdirSync(MIGRATIONS_DIR)
      .filter((f) => /^\d{4}_.+\.sql$/.test(f))
      .filter((f) => Number(f.slice(0, 4)) >= 100);
    const missing = files.filter((f) => {
      const entry = MIGRATION_EXPECTATIONS[f.slice(0, 4)];
      return !entry || `${entry.file}.sql` !== f;
    });
    expect(missing).toEqual([]);
  });

  it("has no entry without a migration file", () => {
    const prefixes = new Set(
      readdirSync(MIGRATIONS_DIR).map((f) => f.slice(0, 4)),
    );
    const orphans = Object.keys(MIGRATION_EXPECTATIONS).filter(
      (key) => !prefixes.has(key),
    );
    expect(orphans).toEqual([]);
  });

  it("gives every migration at least one marker", () => {
    for (const entry of Object.values(MIGRATION_EXPECTATIONS)) {
      expect(entry.markers.length).toBeGreaterThan(0);
    }
  });
});

describe("parseSchemaProbe", () => {
  it("accepts a null cron list when pg_cron is absent", () => {
    expect(
      parseSchemaProbe({ ...probe(), cron_jobs: null }).cron_jobs,
    ).toBeNull();
  });

  it("rejects a malformed probe", () => {
    expect(() => parseSchemaProbe({ tables: [] })).toThrow();
  });
});

describe("checkMigrations", () => {
  it("reports a migration present when its marker exists", () => {
    const p = probe({ tables: { order_push_subscriptions: ["id"] } });
    expect(statusOf(p, "0105")).toBe("present");
  });

  it("reports a migration missing when its marker is absent", () => {
    expect(statusOf(probe(), "0105")).toBe("missing");
  });

  it("matches a column marker on the table and column", () => {
    const p = probe({ tables: { booths: ["pickup_scan_enabled"] } });
    expect(statusOf(p, "0104")).toBe("present");
    expect(statusOf(probe({ tables: { booths: ["id"] } }), "0104")).toBe(
      "missing",
    );
  });

  it("treats a drop migration as present only when the table is gone", () => {
    expect(statusOf(probe(), "0137")).toBe("present");
    expect(
      statusOf(probe({ tables: { order_ready_emails: ["id"] } }), "0137"),
    ).toBe("missing");
  });

  it("matches a function by name and identity arguments", () => {
    const old = probe({
      functions: [fn("place_walkup_order", false, true, "p_booth_id uuid")],
    });
    const next = probe({
      functions: [
        fn(
          "place_walkup_order",
          false,
          true,
          "p_booth_id uuid, p_discount_code text",
        ),
      ],
    });
    expect(statusOf(old, "0139")).toBe("missing");
    expect(statusOf(next, "0139")).toBe("present");
  });

  it("reports body-only migrations as unverifiable", () => {
    expect(statusOf(probe(), "0144")).toBe("unverifiable");
  });

  it("does not call a cron marker missing when pg_cron is unavailable", () => {
    const withoutCron = probe({
      tables: { ops_events: ["id"] },
      cron_jobs: null,
    });
    expect(statusOf(withoutCron, "0108")).toBe("present");
    const withCron = probe({ tables: { ops_events: ["id"] }, cron_jobs: [] });
    expect(statusOf(withCron, "0108")).toBe("missing");
    const scheduled = probe({
      tables: { ops_events: ["id"] },
      cron_jobs: ["qkit-ops-events-purge"],
    });
    expect(statusOf(scheduled, "0108")).toBe("present");
  });

  it("lists newest migrations first", () => {
    const [first, second] = checkMigrations(probe());
    expect(first.migration > second.migration).toBe(true);
  });
});

describe("checkGrants", () => {
  it("accepts the customer RPCs open to anon and authenticated (0033, 0041)", () => {
    const p = probe({
      functions: [
        fn("submit_feedback", true, true, "p_type text"),
        fn("get_booth_for_order", true, true, "p_short_code text"),
      ],
    });
    expect(checkGrants(p)).toEqual([]);
  });

  it.each(["place_order", "hold_cart", "booth_availability"])(
    "flags %s while anon or authenticated can still execute it (0154)",
    (name) => {
      const roles = checkGrants(
        probe({ functions: [fn(name, true, true)] }),
      ).map((f) => f.role);
      expect(roles.sort()).toEqual(["anon", "authenticated"]);
      expect(
        checkGrants(probe({ functions: [fn(name, false, false)] })),
      ).toEqual([]);
    },
  );

  it("flags anon execute on a walk-up order RPC (0088, 0089)", () => {
    const p = probe({ functions: [fn("place_walkup_order", true, true)] });
    expect(checkGrants(p)).toEqual([
      expect.objectContaining({
        kind: "unexpected_execute",
        role: "anon",
        name: "place_walkup_order",
      }),
    ]);
  });

  it("flags a server-only function that regained public execute (0095)", () => {
    const p = probe({ functions: [fn("check_rate_limit", true, true)] });
    const roles = checkGrants(p).map((f) => f.role);
    expect(roles.sort()).toEqual(["anon", "authenticated"]);
  });

  it("flags a customer RPC that lost authenticated execute (0042)", () => {
    const p = probe({ functions: [fn("get_booth_for_order", true, false)] });
    expect(checkGrants(p)).toEqual([
      expect.objectContaining({
        kind: "missing_execute",
        role: "authenticated",
        name: "get_booth_for_order",
      }),
    ]);
  });

  it("accepts the helpers authenticated still needs and flags anon on them (0146)", () => {
    const helpers = [
      "can_create_booth",
      "gen_short_code",
      "booth_remaining_stock",
    ];
    const ok = probe({ functions: helpers.map((n) => fn(n, false, true)) });
    expect(checkGrants(ok)).toEqual([]);
    const open = probe({ functions: helpers.map((n) => fn(n, true, true)) });
    expect(checkGrants(open).map((f) => f.role)).toEqual([
      "anon",
      "anon",
      "anon",
    ]);
  });

  it("flags the definer-only helpers if either role can execute them (0146)", () => {
    const p = probe({
      functions: [
        fn("booth_open", true, true),
        fn("order_item_quantities", true, true),
      ],
    });
    expect(checkGrants(p)).toHaveLength(4);
  });

  it("flags the probe itself if it is ever exposed (0091 style lockdown)", () => {
    const p = probe({ functions: [fn("admin_schema_probe", false, true)] });
    expect(checkGrants(p)).toHaveLength(1);
  });

  it("skips trigger functions, which Postgres grants to PUBLIC by default", () => {
    const p = probe({
      functions: [{ ...fn("some_trigger_fn", true, true), is_trigger: true }],
    });
    expect(checkGrants(p)).toEqual([]);
  });

  it("ignores expected functions that are not installed", () => {
    expect(checkGrants(probe())).toEqual([]);
  });

  it("keeps the allowlists disjoint", () => {
    const overlap = PUBLIC_RPCS.filter((n) =>
      AUTHENTICATED_ONLY_RPCS.includes(n),
    );
    expect(overlap).toEqual([]);
  });
});

describe("buildSchemaReport", () => {
  it("combines migrations and grant findings", () => {
    const report = buildSchemaReport(
      probe({ functions: [fn("check_rate_limit", true, false)] }),
    );
    expect(report.migrations).toHaveLength(
      Object.keys(MIGRATION_EXPECTATIONS).length,
    );
    expect(report.grants).toHaveLength(1);
  });
});
