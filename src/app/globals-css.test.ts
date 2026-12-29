import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

describe("globals.css", () => {
  it("gives toast buttons a 44px height on phones and touch screens", () => {
    expect(css).toMatch(
      /@media \(pointer: coarse\), \(max-width: 600px\)\s*\{\s*\[data-sonner-toast\] \[data-button\]\s*\{\s*min-height:\s*2\.75rem/,
    );
  });

  it("keeps the sheet scrim at black 50%", () => {
    expect(css).toMatch(
      /\[data-slot="sheet-overlay"\]\s*\{[^}]*background-color:\s*rgb\(0 0 0 \/ 0\.5\)/,
    );
  });
});
