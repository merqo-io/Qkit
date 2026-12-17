"use client";

import { useRouter } from "next/navigation";
import { SegmentedControl } from "@merqo/ui";

export type ViewSwitchView = "overview" | "orders";

/** Hrefs arrive as strings because the tab targets keep booth and date state the server computed. */
export function ViewSwitch({
  active,
  hrefs,
}: {
  active: ViewSwitchView;
  hrefs: Record<ViewSwitchView, string>;
}) {
  const router = useRouter();
  return (
    <SegmentedControl
      ariaLabel="Insights views"
      options={[
        { value: "overview", label: "Overview" },
        { value: "orders", label: "History" },
      ]}
      value={active}
      onChange={(next: ViewSwitchView) => {
        if (next !== active) router.push(hrefs[next]);
      }}
      optionClassName="pointer-coarse:min-h-11"
    />
  );
}
