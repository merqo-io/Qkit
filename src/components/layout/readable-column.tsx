import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@merqo/ui/primitives";

// Line-length caps for prose and search inside a full-width page. They live
// here, not in page.tsx or loading.tsx, because the dashboard width guard
// bans every literal max-w class in those files.
const CAPS = {
  blurb: "max-w-xl",
  search: "max-w-2xl",
  article: "max-w-3xl",
} as const;

type Props = ComponentPropsWithoutRef<"div"> & {
  cap: keyof typeof CAPS;
};

export function ReadableColumn({ cap, className, ...rest }: Props) {
  return <div className={cn(CAPS[cap], className)} {...rest} />;
}
