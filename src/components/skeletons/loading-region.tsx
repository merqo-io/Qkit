import type { ReactNode } from "react";

// One status region per loading state: screen readers hear "Loading" once and
// the shaped placeholders stay hidden from the accessibility tree.
// contentClassName styles the box that directly wraps the placeholders, so
// spacing and grid utilities reach them; without it the wrapper is transparent.
export function LoadingRegion({
  children,
  className,
  contentClassName,
}: {
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className={contentClassName ?? "contents"}>
        {children}
      </div>
    </div>
  );
}
