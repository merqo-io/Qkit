"use client";

import { LayoutDashboard } from "lucide-react";
import { Label, Switch } from "@merqo/ui/primitives";

import { InfoTooltip } from "@merqo/ui";

import { Section } from "@/components/widgets/ticket-section";

interface Props {
  showReadyColumn: boolean;
  onShowReadyColumnChange: (value: boolean) => void;
  showUnpaidBorder: boolean;
  onShowUnpaidBorderChange: (value: boolean) => void;
  showNameOnDisplay: boolean;
  onShowNameOnDisplayChange: (value: boolean) => void;
  saving: boolean;
}

function SwitchRow({
  id,
  label,
  help,
  tooltip,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  help: string;
  tooltip?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
      />
      <div className="space-y-0.5">
        <span className="flex items-center gap-1.5">
          <Label htmlFor={id} className="text-sm font-medium">
            {label}
          </Label>
          {tooltip && (
            <InfoTooltip
              content={tooltip}
              ariaLabel={`About ${label.toLowerCase()}`}
              trigger="tap"
            />
          )}
        </span>
        <p className="text-xs text-muted-foreground">{help}</p>
      </div>
    </div>
  );
}

export function BoardDisplaySection({
  showReadyColumn,
  onShowReadyColumnChange,
  showUnpaidBorder,
  onShowUnpaidBorderChange,
  showNameOnDisplay,
  onShowNameOnDisplayChange,
  saving,
}: Props) {
  return (
    <Section
      icon={<LayoutDashboard className="size-5" />}
      title="Board display"
      description="Choose what the live board shows."
    >
      <div className="space-y-4">
        <SwitchRow
          id="show-ready-column"
          label="Show a Ready column"
          help="Ready orders otherwise stay at the bottom of Preparing until picked up."
          checked={showReadyColumn}
          onChange={onShowReadyColumnChange}
          disabled={saving}
        />
        <SwitchRow
          id="show-unpaid-border"
          label="Highlight unpaid orders"
          help="Blue border: not paid yet. Blue background: the customer says they paid."
          tooltip="Blue background means the customer says they paid: check your payment app, then tap Review payment on the order. Blue border means not paid yet, and only shows while this is on."
          checked={showUnpaidBorder}
          onChange={onShowUnpaidBorderChange}
          disabled={saving}
        />
        <SwitchRow
          id="show-name-on-display"
          label="Show customer names on the Customer screen"
          help="First name under each number on the TV. Anyone near the screen can read it."
          checked={showNameOnDisplay}
          onChange={onShowNameOnDisplayChange}
          disabled={saving}
        />
      </div>
    </Section>
  );
}
