import type { ReactNode } from "react";

// One status region per loading state: screen readers hear "Loading" once and
// the shaped placeholders stay hidden from the accessibility tree.
export function LoadingRegion({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="contents">
        {children}
      </div>
    </div>
  );
}
