"use client";

import Link from "next/link";
import {
  createContext,
  type ComponentProps,
  useContext,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { cn } from "@merqo/ui/primitives";

type NavKind = "view" | "filter";

type NavPending = {
  pending: boolean;
  /** Filter navigations carry an optimistic update and dim only the results; the rest dim the whole view. */
  kind: NavKind;
  /** Pushes inside a transition so the old content stays up, dimmed, until the new one is ready. */
  navigate: (href: string, optimistic?: () => void) => void;
};

const NavPendingContext = createContext<NavPending | null>(null);

/** Null outside the Insights page, where callers fall back to a plain navigation. */
export function useNavPending(): NavPending | null {
  return useContext(NavPendingContext);
}

export function NavPendingProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [kind, setKind] = useState<NavKind>("view");
  const value = useMemo<NavPending>(
    () => ({
      pending,
      kind,
      navigate: (href, optimistic) => {
        setKind(optimistic ? "filter" : "view");
        startTransition(() => {
          optimistic?.();
          router.push(href);
        });
      },
    }),
    [pending, kind, router],
  );
  return (
    <NavPendingContext.Provider value={value}>
      {children}
    </NavPendingContext.Provider>
  );
}

/** Dims its children while a navigation is in flight instead of blanking them to a skeleton. */
export function PendingContent({
  scope,
  children,
}: {
  scope: NavKind;
  children: ReactNode;
}) {
  const nav = useNavPending();
  const pending = Boolean(nav?.pending && nav.kind === scope);
  return (
    <div
      aria-busy={pending}
      className={cn(
        "transition-opacity duration-150",
        pending && "pointer-events-none opacity-60",
      )}
    >
      {children}
    </div>
  );
}

/**
 * A Link that navigates inside the shared transition, so the click dims the
 * current view at once. Modified clicks fall through to the browser.
 */
export function PendingLink({
  href,
  onClick,
  ...rest
}: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const nav = useNavPending();
  return (
    <Link
      href={href}
      onClick={(e) => {
        onClick?.(e);
        const plain =
          e.button === 0 &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.shiftKey &&
          !e.altKey;
        if (e.defaultPrevented || !plain || !nav) return;
        e.preventDefault();
        nav.navigate(href);
      }}
      {...rest}
    />
  );
}
