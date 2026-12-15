import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { findPageWidthViolations } from "@merqo/ui";

const ROOT = join(__dirname);

function pageFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return pageFiles(full);
    return name === "page.tsx" || name === "loading.tsx" ? [full] : [];
  });
}

describe("dashboard page widths", () => {
  const files = pageFiles(ROOT);

  it("finds the dashboard route files", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((f) => relative(ROOT, f)))(
    "%s carries no max-w cap; width comes from PageContainer",
    (file) => {
      const source = readFileSync(join(ROOT, file), "utf8");
      expect(findPageWidthViolations(source), file).toEqual([]);
    },
  );
});
