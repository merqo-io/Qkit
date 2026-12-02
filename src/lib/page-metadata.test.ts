import { describe, expect, it } from "vitest";
import { pageMetadata, SITE_DESCRIPTION } from "./page-metadata";

describe("pageMetadata", () => {
  it("falls back to the site description and carries the parent images", async () => {
    const images = [{ url: "https://qkit.merqo.io/opengraph-image.png" }];
    const meta = await pageMetadata(
      { title: "Terms" },
      Promise.resolve({ openGraph: { images }, twitter: { images } }) as never,
    );
    expect(meta.openGraph).toMatchObject({
      title: "Terms | QKit",
      description: SITE_DESCRIPTION,
      images,
    });
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Terms | QKit",
      images,
    });
  });
});
