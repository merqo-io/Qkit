import type { ComponentProps } from "react";
import { InfoTooltip } from "@merqo/ui";

const TOUCH_HIT_AREA =
  "inline-flex pointer-coarse:[&_button]:relative pointer-coarse:[&_button]:after:absolute pointer-coarse:[&_button]:after:-inset-3.5 pointer-coarse:[&_button]:after:content-['']";

export function TouchInfoTooltip(props: ComponentProps<typeof InfoTooltip>) {
  return (
    <span className={TOUCH_HIT_AREA}>
      <InfoTooltip {...props} />
    </span>
  );
}
