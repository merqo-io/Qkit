// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { AdminVendorListSkeleton, AdminVendorPageSkeleton } from "@merqo/ui";
import VendorsLoading from "./loading";
import VendorLoading from "./[id]/loading";

describe("vendor route skeletons", () => {
  it.each([
    ["list", VendorsLoading, AdminVendorListSkeleton],
    [
      "vendor",
      VendorLoading,
      () => <AdminVendorPageSkeleton panelsLayout="wide" />,
    ],
  ])("takes the shared %s page's shape", (_, Loading, Skeleton) => {
    const shared = render(<Skeleton />).container.innerHTML;
    cleanup();
    expect(render(<Loading />).container.innerHTML).toBe(shared);
  });
});
