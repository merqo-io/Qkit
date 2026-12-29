"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AdminActionDialog } from "@merqo/ui";
import { Label, Switch, Textarea } from "@merqo/ui/primitives";

import { admin } from "@/lib/admin-manifest";
import type { PlatformSettingsConfig } from "@/lib/platform-settings";
import { setBanner } from "./actions";

/** Admin toggle for the site-wide maintenance banner (informational only). */
export function BannerForm({ initial }: { initial: PlatformSettingsConfig }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial.banner_enabled);
  const [message, setMessage] = useState(initial.banner_message);

  async function save() {
    const res = await setBanner({
      banner_enabled: enabled,
      banner_message: message,
    });
    if (res.success) {
      toast.success("Banner updated");
      router.refresh();
    }
    return res;
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex min-h-11 items-center gap-3">
        <Switch
          id="banner-enabled"
          checked={enabled}
          onCheckedChange={setEnabled}
        />
        <Label
          htmlFor="banner-enabled"
          className="flex min-h-11 items-center text-sm font-medium"
        >
          Show maintenance banner site-wide
        </Label>
      </div>
      <div className="space-y-1.5">
        <Label
          htmlFor="banner-message"
          className="text-xs font-medium text-muted-foreground"
        >
          Message
        </Label>
        <Textarea
          id="banner-message"
          value={message}
          maxLength={280}
          onChange={(e) => setMessage(e.target.value)}
          className="rounded-lg"
          placeholder="e.g. Scheduled maintenance 10pm-11pm SGT, some things may be slow."
        />
      </div>
      <AdminActionDialog
        capability={admin.capabilities["qkit.banner.set"]}
        onAction={save}
        description={
          enabled
            ? "Every visitor, customers included, will see this banner."
            : "The banner will be hidden from every visitor."
        }
        pendingLabel="Saving..."
        triggerVariant="default"
        className="min-h-11 rounded-lg"
      />
      <p className="text-xs text-muted-foreground">
        Informational only. Never blocks ordering or the dashboard. Shown to
        every visitor, including anonymous customers.
      </p>
    </div>
  );
}
