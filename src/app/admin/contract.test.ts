import path from "node:path";
import { checkAdminContract } from "@merqo/ui/testing";
import { expect, it, vi } from "vitest";
import { admin } from "@/lib/admin-manifest";
import { ADMIN_TABS } from "./admin-frame";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin" }));

it("meets the admin portal standard", () => {
  expect(
    checkAdminContract({
      manifest: admin,
      tabs: ADMIN_TABS,
      adminDir: path.resolve(process.cwd(), "src/app/admin"),
      // Booth pages are reached from a vendor, so they have no tab.
      allowUndeclared: ["booths"],
    }),
  ).toEqual([]);
});
