import type { Metadata, ResolvingMetadata } from "next";

export const SITE_NAME = "QKit";
export const SITE_TITLE = "QKit | Run your booth, not the queue";
export const SITE_DESCRIPTION =
  "Customers scan your QR or open your link and order from their phone. You run every order from one live board.";

interface PageMetadataInput {
  title: string;
  description?: string;
}

/**
 * Next replaces `openGraph` and `twitter` per page instead of merging them, so a
 * page that sets only `title` shares the home title. This sets the page's own
 * values and carries the root share image over from the resolved parent.
 */
export async function pageMetadata(
  { title, description = SITE_DESCRIPTION }: PageMetadataInput,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const { openGraph, twitter } = await parent;
  const shareTitle = `${title} | ${SITE_NAME}`;
  return {
    title,
    description,
    openGraph: {
      siteName: SITE_NAME,
      type: "website",
      title: shareTitle,
      description,
      images: openGraph?.images,
    },
    twitter: {
      card: "summary_large_image",
      title: shareTitle,
      description,
      images: twitter?.images,
    },
  };
}
