"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AdminActionDialog } from "@merqo/ui";

import { admin } from "@/lib/admin-manifest";
import { setVendorShowcase } from "../../actions";

/**
 * Admin control for listing a vendor in the landing page's "Vendors on qkit"
 * showcase.
 */
export function ShowcaseToggle({
  vendorId,
  initial,
}: {
  vendorId: string;
  initial: boolean;
}) {
  const router = useRouter();
  const label = initial ? "Hide from landing page" : "Show on landing page";

  async function change() {
    const res = await setVendorShowcase({ id: vendorId, show: !initial });
    if (res.success) {
      toast.success(
        initial ? "Hidden from the landing page" : "Shown on the landing page",
      );
      router.refresh();
    }
    return res;
  }

  return (
    <div className="w-full space-y-1.5 rounded-xl border border-border bg-card px-4 py-3">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium">
          {initial ? "Shown on landing page" : "Not on landing page"}
        </p>
        <AdminActionDialog
          capability={admin.capabilities["qkit.vendor.showcase"]}
          onAction={change}
          triggerLabel={label}
          title={label}
          description={
            initial
              ? "This vendor's profile name and picture are removed from the QKit landing page."
              : "This vendor's profile name and picture become public on the QKit landing page. Get the vendor's permission first."
          }
          confirmLabel={label}
          pendingLabel="Saving..."
          className="min-h-11 rounded-lg"
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Lists this vendor&apos;s profile name and picture under &quot;Vendors on
        QKit&quot;. Get the vendor&apos;s permission first.
      </p>
    </div>
  );
}
