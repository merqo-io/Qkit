"use client";

import { CircleDollarSign } from "lucide-react";
import { Label, Switch } from "@merqo/ui/primitives";

import { Section } from "@/components/widgets/ticket-section";

interface Props {
  showUnpaidBorder: boolean;
  onShowUnpaidBorderChange: (value: boolean) => void;
  saving: boolean;
}

export function UnpaidOrdersSection({
  showUnpaidBorder,
  onShowUnpaidBorderChange,
  saving,
}: Props) {
  return (
    <Section
      icon={<CircleDollarSign className="size-5" />}
      title="Unpaid orders"
      description="Make orders that are not paid yet easy to spot on the board."
    >
      <div className="flex items-center gap-3">
        <Switch
          id="show-unpaid-border"
          checked={showUnpaidBorder}
          onCheckedChange={onShowUnpaidBorderChange}
          disabled={saving}
        />
        <div className="space-y-0.5">
          <Label htmlFor="show-unpaid-border" className="text-sm font-medium">
            Highlight unpaid orders
          </Label>
          <p className="text-xs text-muted-foreground">
            Blue border on orders that are not paid yet.
          </p>
        </div>
      </div>
    </Section>
  );
}
