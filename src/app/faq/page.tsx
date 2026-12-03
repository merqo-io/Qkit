import type { Metadata, ResolvingMetadata } from "next";
import { FaqPage } from "@merqo/ui";

import { Nav } from "@/components/landing/nav";
import { signOutToHome } from "@/app/actions/auth";
import { getLandingNavUser } from "@/lib/landing-nav-user";
import { SiteFooter } from "@/components/widgets/site-footer";
import { pageMetadata } from "@/lib/page-metadata";
import { createServerClient } from "@/lib/supabase/server";
import { FAQ_GROUPS, FAQ_INTRO, FAQ_TITLE } from "./faq-content";

export const revalidate = 0;

export function generateMetadata(
  _props: unknown,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return pageMetadata(
    {
      title: "FAQ",
      description:
        "How QKit works at a stall, how payment and cost work, and what it does with your orders and your customers' details.",
    },
    parent,
  );
}

export default async function FaqRoute() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <div className="min-h-screen">
      <Nav user={await getLandingNavUser(user)} signOutAction={signOutToHome} />
      <main>
        <FaqPage title={FAQ_TITLE} intro={FAQ_INTRO} groups={FAQ_GROUPS} />
      </main>
      <SiteFooter showSignIn />
    </div>
  );
}
