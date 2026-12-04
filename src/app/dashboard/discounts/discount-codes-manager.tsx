"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDialog, SegmentedControl } from "@merqo/ui";
import { Button, Input, Label, Switch } from "@merqo/ui/primitives";

import { ProLock } from "@/components/widgets/pro-lock";
import { describeDiscount, type DiscountKind } from "@/lib/discount";
import {
  createDiscountCode,
  deleteDiscountCode,
  setDiscountCodeActive,
} from "./actions";

export interface CodeRow {
  id: string;
  code: string;
  kind: DiscountKind;
  value: number | null;
  booth_id: string | null;
  item_id: string | null;
  expires_at: string | null;
  max_uses: number | null;
  uses: number;
  active: boolean;
}

export interface BoothOption {
  id: string;
  name: string;
  items: Array<{ id: string; name: string; priced: boolean }>;
}

const KIND_OPTIONS = [
  { value: "percent", label: "% off" },
  { value: "fixed", label: "$ off" },
  { value: "free_item", label: "Free item" },
] as const;

const SELECT_CLASS =
  "h-11 w-full rounded-lg border border-input bg-background px-3 text-base";

function status(row: CodeRow): string {
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now())
    return "Expired";
  if (row.max_uses !== null && row.uses >= row.max_uses) return "Used up";
  return row.active ? "Active" : "Off";
}

function CodeItem({ row, booths }: { row: CodeRow; booths: BoothOption[] }) {
  const booth = booths.find((b) => b.id === row.booth_id);
  const itemName = booth?.items.find((i) => i.id === row.item_id)?.name;
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<{ success: boolean; error?: string }>) {
    startTransition(async () => {
      const result = await action();
      if (!result.success) toast.error(result.error ?? "Something went wrong");
    });
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-4 py-3">
      <div className="min-w-0 space-y-0.5">
        <p className="font-mono text-base font-semibold">{row.code}</p>
        <p className="text-sm text-muted-foreground">
          {describeDiscount(row.kind, row.value, itemName)} ·{" "}
          {booth ? booth.name : "All booths"} · {status(row)} · Used {row.uses}
          {row.max_uses !== null ? ` of ${row.max_uses}` : ""}
          {row.expires_at
            ? ` · Ends ${new Date(row.expires_at).toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Singapore" })}`
            : ""}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <Switch
          checked={row.active}
          disabled={pending}
          aria-label={`${row.code} active`}
          onCheckedChange={(checked) =>
            run(() => setDiscountCodeActive(row.id, checked))
          }
        />
        <ConfirmDialog
          trigger={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
            >
              Delete
            </Button>
          }
          title={`Delete ${row.code}?`}
          description="Customers can no longer use this code at checkout."
          consequence="This cannot be undone."
          confirmLabel="Delete code"
          pendingLabel="Deleting…"
          variant="destructive"
          errorMessage="Could not delete the code. Try again."
          onConfirm={async () => {
            const result = await deleteDiscountCode(row.id);
            if (!result.success) throw new Error(result.error);
          }}
        />
      </div>
    </li>
  );
}

function orUndefined(text: string): string | undefined {
  return text === "" ? undefined : text;
}

function isIncomplete(f: {
  code: string;
  isFree: boolean;
  boothId: string;
  itemId: string;
  value: string;
}): boolean {
  if (f.code.trim() === "") return true;
  return f.isFree ? f.boothId === "" || f.itemId === "" : f.value === "";
}

function NewCodeForm({ booths }: { booths: BoothOption[] }) {
  const [pending, startTransition] = useTransition();
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<DiscountKind>("percent");
  const [value, setValue] = useState("");
  const [boothId, setBoothId] = useState("");
  const [itemId, setItemId] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [maxUses, setMaxUses] = useState("");

  const isFree = kind === "free_item";
  const boothItems =
    booths.find((b) => b.id === boothId)?.items.filter((i) => i.priced) ?? [];

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const result = await createDiscountCode({
        code,
        kind,
        value: isFree ? undefined : Number(value),
        boothId: orUndefined(boothId),
        itemId: isFree ? orUndefined(itemId) : undefined,
        expiresOn,
        maxUses: maxUses === "" ? undefined : Number(maxUses),
      });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success("Code created");
      setCode("");
      setValue("");
      setItemId("");
      setExpiresOn("");
      setMaxUses("");
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="discount-code">Code</Label>
          <Input
            id="discount-code"
            value={code}
            maxLength={24}
            placeholder="WELCOME10"
            autoComplete="off"
            className="h-10 rounded-lg font-mono uppercase"
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label>Type</Label>
          <SegmentedControl
            ariaLabel="Discount type"
            options={KIND_OPTIONS}
            value={kind}
            onChange={(next) => {
              setKind(next);
              setItemId("");
            }}
          />
        </div>
        {!isFree && (
          <div className="space-y-2">
            <Label htmlFor="discount-value">
              {kind === "percent" ? "Percent off" : "Dollars off"}
            </Label>
            <Input
              id="discount-value"
              type="number"
              inputMode="decimal"
              min={kind === "percent" ? 1 : 0.01}
              max={kind === "percent" ? 100 : undefined}
              step={kind === "percent" ? 1 : 0.01}
              value={value}
              className="h-10 rounded-lg"
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="discount-booth">Booth</Label>
          <select
            id="discount-booth"
            value={boothId}
            className={SELECT_CLASS}
            onChange={(e) => {
              setBoothId(e.target.value);
              setItemId("");
            }}
          >
            {!isFree && <option value="">All booths</option>}
            {isFree && <option value="">Choose a booth</option>}
            {booths.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        {isFree && (
          <div className="space-y-2">
            <Label htmlFor="discount-item">Free item</Label>
            <select
              id="discount-item"
              value={itemId}
              disabled={boothId === ""}
              className={SELECT_CLASS}
              onChange={(e) => setItemId(e.target.value)}
            >
              <option value="">Choose an item</option>
              {boothItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="discount-expiry">Last day (optional)</Label>
          <Input
            id="discount-expiry"
            type="date"
            value={expiresOn}
            className="h-10 rounded-lg"
            onChange={(e) => setExpiresOn(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="discount-max-uses">Total uses (optional)</Label>
          <Input
            id="discount-max-uses"
            type="number"
            inputMode="numeric"
            min={1}
            placeholder="No limit"
            value={maxUses}
            className="h-10 rounded-lg"
            onChange={(e) => setMaxUses(e.target.value)}
          />
        </div>
      </div>
      <Button
        type="submit"
        className="h-11 rounded-xl"
        disabled={
          pending || isIncomplete({ code, isFree, boothId, itemId, value })
        }
      >
        {pending ? "Creating…" : "Create code"}
      </Button>
    </form>
  );
}

export function DiscountCodesManager({
  codes,
  booths,
  canCreate,
}: {
  codes: CodeRow[];
  booths: BoothOption[];
  canCreate: boolean;
}) {
  return (
    <div className="space-y-8">
      {canCreate ? (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold">New code</h2>
          <NewCodeForm booths={booths} />
        </section>
      ) : (
        <section className="space-y-3 rounded-xl border border-border px-4 py-4">
          <h2 className="font-display text-lg font-semibold">
            Discount codes are a Pro feature
          </h2>
          <p className="text-sm text-muted-foreground">
            Pro or an Event Pass lets you create codes your customers enter at
            checkout. Codes you made earlier stay here and apply again when Pro
            or a pass is active.
          </p>
          <ProLock feature="discount_codes" label="Pro" />
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold">Your codes</h2>
        {codes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No codes yet.</p>
        ) : (
          <ul className="space-y-2">
            {codes.map((row) => (
              <CodeItem key={row.id} row={row} booths={booths} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
