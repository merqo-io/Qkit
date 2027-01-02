import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { visibleSourceText } from "./source-text";

const SRC = path.resolve(__dirname, "../..");

// Button names the app no longer has, and claims that are no longer true. A
// vendor following any of these looks for something that is not on the screen.
const RETIRED = [
  /Start now/,
  /Mark (?:(?:N|\{[^}]*\}) )?Ready\b/,
  /Picked Up/,
  /Review payment/,
  /do not take discount codes/,
  /from History/,
  /phone number is optional/i,
  /then confirm in PayKit/,
  /decline payments in PayKit/,
];

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) sources(full, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
      out.push(full);
  }
  return out;
}

describe("retired labels", () => {
  // Comments are stripped, so only text a user could read is checked: help
  // articles, the tour, tooltips, the FAQ and the landing page alike.
  it("appear nowhere in text a user can read", () => {
    const offending = sources(SRC).flatMap((file) => {
      const text = visibleSourceText(readFileSync(file, "utf8")).replace(
        /\s+/g,
        " ",
      );
      return RETIRED.filter((label) => label.test(text)).map(
        (label) => `${path.relative(SRC, file)}: ${label.source}`,
      );
    });
    expect(offending).toEqual([]);
  });
});
