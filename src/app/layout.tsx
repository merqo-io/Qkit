import type { Metadata, Viewport } from "next";
import { Fraunces, Hanken_Grotesk, Space_Mono } from "next/font/google";
import { headers } from "next/headers";
import { ThemeProvider } from "next-themes";
import { themeProps } from "@merqo/ui/next";
import { Providers } from "@/components/layout/providers";
import { ServiceWorkerRegistrar } from "@/components/layout/service-worker-registrar";
import { MaintenanceBanner } from "@/components/layout/maintenance-banner";
import {
  DEFAULT_PLATFORM_SETTINGS,
  platformSettings,
} from "@/lib/platform-settings";
import { createServerClient } from "@/lib/supabase/server";
import { BRAND_KHAKI } from "@/lib/brand";
import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
  axes: ["SOFT", "WONK", "opsz"],
});

const hanken = Hanken_Grotesk({
  subsets: ["latin"],
  variable: "--font-hanken",
  display: "swap",
});

const spaceMono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-space-mono",
  display: "swap",
});

const SITE_TITLE = "QKit | Take orders, not queues";
const SITE_DESCRIPTION =
  "Customers scan your QR or open your link, order and pay by PayNow. You run every order from one live board.";

export const metadata: Metadata = {
  metadataBase: new URL("https://qkit.merqo.io"),
  title: {
    default: SITE_TITLE,
    template: "%s | QKit",
  },
  description: SITE_DESCRIPTION,
  openGraph: {
    siteName: "QKit",
    type: "website",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  // iOS standalone PWA chrome (status bar + home-screen title).
  appleWebApp: { capable: true, title: "QKit", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: BRAND_KHAKI,
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Anonymous-safe (same client shape as the public order page): read errors
  // fail closed to "no banner" (DEFAULT_PLATFORM_SETTINGS) rather than
  // breaking every single page load site-wide over a display-only feature.
  // The client is still made on every request: it reads the cookies, which
  // keeps every page rendered per request. Only the query is skipped while a
  // recent answer is remembered, so no page is built once with a banner state
  // frozen into it.
  // The proxy mints the nonce; next-themes stamps it on its inline script.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  let banner = DEFAULT_PLATFORM_SETTINGS;
  try {
    const supabase = await createServerClient();
    banner = await platformSettings(async () => {
      const { data, error } = await supabase
        .from("platform_settings")
        .select("banner_enabled, banner_message")
        .eq("id", 1)
        .maybeSingle();
      if (error) console.error("platform_settings read failed", error.message);
      return error ? null : data;
    });
  } catch {
    console.error("platform_settings request failed");
  }

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${fraunces.variable} ${hanken.variable} ${spaceMono.variable}`}
    >
      <body>
        <ServiceWorkerRegistrar />
        <MaintenanceBanner
          enabled={banner.banner_enabled}
          message={banner.banner_message}
        />
        <ThemeProvider {...themeProps} nonce={nonce}>
          <Providers>{children}</Providers>
        </ThemeProvider>
      </body>
    </html>
  );
}
