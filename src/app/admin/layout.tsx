import { redirect } from "next/navigation";
import Link from "next/link";
import { Bell } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button } from "@merqo/ui/primitives";

// eslint-disable-next-line no-restricted-imports -- admin reads rows across vendors that RLS hides; gated by requireAdmin
import { createServerClient, createServiceClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/admin/access";
import type { MerqoSupportMessagesSchema } from "@/lib/merqo/support";
import { AdminFrame } from "./admin-frame";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Gate every /admin route: non-admins get a 404 from requireAdmin.
  await requireAdmin();

  // Attention count for the bell: open help requests, the vendor-raised inbox
  // an admin acts on. Count-only (head:true) on the indexed status column.
  // merqo.support_messages' SELECT policy gates on merqo.merqo_team
  // membership, not qkit.admins — the RLS-scoped client would silently return
  // zero rows for a qkit admin who isn't also a merqo_team member, so this one
  // query needs the service client instead (mirrors admin/page.tsx).
  const merqoClient =
    (await createServiceClient()) as unknown as SupabaseClient<MerqoSupportMessagesSchema>;
  const openMessages = await merqoClient
    .schema("merqo")
    .from("support_messages")
    .select("id", { count: "exact", head: true })
    .eq("kit_slug", "qkit")
    .eq("status", "open");
  const attention = openMessages.count ?? 0;

  // eslint-disable-next-line merqo-admin/access-check -- ending a session needs no staff rights
  async function signOut() {
    "use server";
    const supabase = await createServerClient();
    await supabase.auth.signOut();
    redirect("/login");
  }

  return (
    <AdminFrame
      wordmark={
        <span className="font-display text-xl font-semibold tracking-tight">
          <span className="text-primary">Q</span>Kit
        </span>
      }
      actions={
        <>
          <Link
            href="/admin"
            aria-label={
              attention > 0
                ? `${attention} items need attention`
                : "Nothing needs attention"
            }
            className="relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Bell className="size-5" />
            {attention > 0 && (
              <span className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-status-cancelled px-1 text-[0.625rem] font-bold leading-none text-solid-foreground">
                {attention > 9 ? "9+" : attention}
              </span>
            )}
          </Link>
          <form action={signOut}>
            <Button
              variant="outline"
              size="sm"
              type="submit"
              className="min-h-11 rounded-lg"
            >
              Sign out
            </Button>
          </form>
        </>
      }
    >
      {children}
    </AdminFrame>
  );
}
