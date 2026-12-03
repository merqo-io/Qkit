import type { Metadata, ResolvingMetadata } from "next";
import Link from "next/link";
import { AboutMerqo } from "@merqo/ui";
import { Button } from "@merqo/ui/primitives";

import { Nav } from "@/components/landing/nav";
import { signOutToHome } from "@/app/actions/auth";
import { getLandingNavUser } from "@/lib/landing-nav-user";
import { SiteFooter } from "@/components/widgets/site-footer";
import { pageMetadata } from "@/lib/page-metadata";
import { createServerClient } from "@/lib/supabase/server";

export const revalidate = 0;

export function generateMetadata(
  _props: unknown,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return pageMetadata(
    {
      title: "About",
      description:
        "QKit is a booth ordering tool from merqo: customers scan a QR to order, vendors run every order from one live board.",
    },
    parent,
  );
}

export default async function AboutPage() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <div className="min-h-screen">
      <Nav user={await getLandingNavUser(user)} signOutAction={signOutToHome} />
      <AboutMerqo kitName="qkit">
        <Button asChild size="lg">
          <Link href="/#how">See how QKit works</Link>
        </Button>
      </AboutMerqo>
      <SiteFooter showSignIn />
    </div>
  );
}
