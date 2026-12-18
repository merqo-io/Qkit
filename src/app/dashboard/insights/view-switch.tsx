"use client";

import { useOptimistic } from "react";
import { useRouter } from "next/navigation";
import { SegmentedControl } from "@merqo/ui";
import { useNavPending } from "./nav-pending";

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
  const nav = useNavPending();
  const [shown, setShown] = useOptimistic(active);
  return (
    <SegmentedControl
      ariaLabel="Insights views"
      options={[
        { value: "overview", label: "Overview" },
        { value: "orders", label: "History" },
      ]}
      value={shown}
      onChange={(next: ViewSwitchView) => {
        if (next === shown) return;
        if (nav) nav.navigate(hrefs[next], () => setShown(next));
        else router.push(hrefs[next]);
      }}
      optionClassName="pointer-coarse:min-h-11"
    />
  );
}
