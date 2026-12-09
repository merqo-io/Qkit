import { Footer } from "@merqo/ui";

/**
 * qkit's copy of the family footer: `@merqo/ui`'s shared `Footer` with the
 * qkit wordmark and tagline. The landing page and `/about` pass `showSignIn`;
 * the dashboard leaves it off, since everyone there is already signed in.
 * `reserveBackToTop` is for pages that render the fixed `BackToTop` button
 * (only the landing page), so its links stay clear of it.
 */
export function SiteFooter({
  showSignIn = false,
  reserveBackToTop = false,
}: {
  showSignIn?: boolean;
  reserveBackToTop?: boolean;
}) {
  return (
    <Footer
      wordmark={
        // eslint-disable-next-line @next/next/no-html-link-for-pages -- Link leaves the old hash in the URL bar on a fragment-only jump
        <a
          href="/#top"
          aria-label="QKit home, back to top"
          className="font-display text-xl font-semibold text-foreground transition-opacity hover:opacity-80"
        >
          <span className="text-primary">Q</span>Kit
        </a>
      }
      tagline="a merqo kit"
      kitName="qkit"
      copyright="© 2026 merqo"
      showSignIn={showSignIn}
      reserveBackToTop={reserveBackToTop}
      faqHref="/faq"
      layout="compact"
    />
  );
}
