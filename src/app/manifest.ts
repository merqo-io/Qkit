import type { MetadataRoute } from "next";
import { BRAND_KHAKI, BRAND_OAT } from "@/lib/brand";

// `display: standalone` is what makes the app installable, and iOS only enables
// Web Notifications for a PWA added to the home screen in standalone mode.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "QKit: run your booth, not the queue",
    short_name: "QKit",
    description:
      "Customers scan your QR or open your link and order from their phone. You run every order from one live board.",
    start_url: "/",
    display: "standalone",
    background_color: BRAND_OAT,
    theme_color: BRAND_KHAKI,
    icons: [
      { src: "/icon-192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icon-512",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
