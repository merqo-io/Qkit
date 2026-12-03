import type { Metadata, ResolvingMetadata } from "next";
import { legalPageMetadata } from "@merqo/ui";

import { pageMetadata } from "@/lib/page-metadata";
import { LegalPageClient } from "../legal-page-client";

export function generateMetadata(
  _props: unknown,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const { title } = legalPageMetadata("privacy");
  return pageMetadata({ title: String(title) }, parent);
}

export default function PrivacyPage() {
  return <LegalPageClient doc="privacy" />;
}
