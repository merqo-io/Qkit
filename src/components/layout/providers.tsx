"use client";

import Link from "next/link";
import { AppLinkProvider, Toaster } from "@merqo/ui";
import { TooltipProvider } from "@merqo/ui/primitives";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <AppLinkProvider component={Link}>
      <TooltipProvider>
        {children}
        <Toaster />
      </TooltipProvider>
    </AppLinkProvider>
  );
}
