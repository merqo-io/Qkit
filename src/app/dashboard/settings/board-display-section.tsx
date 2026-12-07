"use client";

import { LayoutDashboard } from "lucide-react";
import { Label, Switch } from "@merqo/ui/primitives";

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
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  help: string;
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
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        <p className="text-xs text-muted-foreground">{help}</p>
      </div>
    </div>
  );
}

function KeyRow({
  swatchClassName,
  children,
}: {
  swatchClassName: string;
  children: string;
}) {
  return (
    <li className="flex items-center gap-3">
      <span
        aria-hidden
        className={`h-6 w-10 shrink-0 rounded-md border-2 border-border bg-card ${swatchClassName}`}
      />
      <span className="text-xs text-muted-foreground">{children}</span>
    </li>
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
          help="Blue border on orders that are not paid yet."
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
        <ul aria-label="Colour key" className="space-y-2 border-t pt-3">
          <KeyRow swatchClassName="ticket-paid-claimed">
            Blue background: the customer says they paid. Check your payment
            app, then tap Review payment on the order.
          </KeyRow>
          <KeyRow swatchClassName="ticket-unpaid">
            Blue border: not paid yet (only when Highlight unpaid orders is on).
          </KeyRow>
        </ul>
      </div>
    </Section>
  );
}
