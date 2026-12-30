import { Suspense } from "react";
import { requireEntitledVendor } from "@/lib/supabase/get-entitlement";
import { BackButton, PageContainer } from "@merqo/ui";
import { ProfileForm } from "./profile-form";
import { PageHeader } from "@merqo/ui";
import { Skeleton } from "@merqo/ui/primitives";
import { TelegramAlerts } from "./telegram-alerts";

export const revalidate = 0;

export default async function ProfilePage() {
  // Same primed entitlement cache as the layout — avoids a second vendor read.
  const { user, vendor } = await requireEntitledVendor();

  // display_name and avatar_url are arbitrary JSON on the auth user — read
  // defensively. avatar_url is the vendor's optional custom profile icon.
  const raw = user.user_metadata?.display_name;
  const displayName = typeof raw === "string" ? raw : "";
  const rawAvatar = user.user_metadata?.avatar_url;
  const avatarUrl = typeof rawAvatar === "string" ? rawAvatar : null;

  return (
    <PageContainer width="form" className="space-y-8">
      <PageHeader
        eyebrow="Your account"
        title="Profile"
        className="mb-8"
        back={
          <div className="-ml-2.5">
            <BackButton href="/dashboard" label="Back to board" />
          </div>
        }
      >
        Your business name, profile icon, how we address you, and your sign-in
        password. Each section saves on its own.
      </PageHeader>

      <ProfileForm
        stallName={vendor.name}
        displayName={displayName}
        email={user.email ?? ""}
        vendorId={user.id}
        avatarUrl={avatarUrl}
        socialLinks={vendor.social_links}
        alerts={
          // Streamed so a slow merqo never holds up the rest of the page.
          <Suspense fallback={<Skeleton className="h-32 w-full rounded-lg" />}>
            <TelegramAlerts vendorId={user.id} />
          </Suspense>
        }
      />
    </PageContainer>
  );
}
