"use client";

import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  CircleAlert,
} from "lucide-react";
import { EmptyState, formatMoney } from "@merqo/ui";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
} from "@merqo/ui/primitives";
import type {
  MoneyRowView,
  OverviewModel,
  RushView,
  SoldView,
} from "./overview-model";
import { TouchInfoTooltip } from "../booths/touch-info-tooltip";
import { PendingLink } from "./nav-pending";
import { useBasis } from "./use-basis";

const money = (cents: number) => formatMoney(cents, { trimWholeDollars: true });

const TONE: Record<MoneyRowView["tone"], string> = {
  success: "text-success",
  claimed: "text-status-claimed",
  muted: "text-muted-foreground",
  default: "",
};

const BUSINESS_DAY_HINT =
  "Each day runs until 4am, so late-night orders count with the evening before.";

const GROUP = "overflow-hidden rounded-xl border border-border bg-card";
const ROW =
  "flex min-h-15 items-center gap-3 border-t border-border px-4 py-2.5 first:border-t-0";

function DatePicker({ model }: { model: OverviewModel }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5 self-start text-muted-foreground pointer-coarse:min-h-11"
        >
          {model.dayLabel}
          <ChevronDown aria-hidden="true" className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-96 w-80 overflow-y-auto p-1"
      >
        {model.months.map((m) => (
          <section key={m.month} aria-label={m.label}>
            <div className="border-b border-border px-2 py-2.5">
              <p className="font-semibold">
                {m.label}{" "}
                <span className="font-mono">{money(m.madeCents)}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                {m.daysOut} {m.daysOut === 1 ? "day" : "days"} out
              </p>
            </div>
            {m.days.map((d) => (
              <PendingLink
                key={d.day}
                href={d.href}
                onClick={() => setOpen(false)}
                aria-current={d.day === model.day ? "date" : undefined}
                className="flex min-h-11 items-center justify-between gap-3 rounded-sm px-2 text-sm hover:bg-accent aria-[current=date]:bg-accent"
              >
                <span className="font-medium">{d.label}</span>
                <span className="text-muted-foreground">
                  {d.orderCount} {d.orderCount === 1 ? "order" : "orders"} ·{" "}
                  <span className="font-mono font-bold text-foreground">
                    {money(d.madeCents)}
                  </span>
                </span>
              </PendingLink>
            ))}
          </section>
        ))}
      </PopoverContent>
    </Popover>
  );
}

function Hero({ model }: { model: OverviewModel }) {
  const [basis, toggle] = useBasis();
  const cmp = model.comparisons[basis];
  const lastDay = basis === "last-day-out";
  const sign = cmp && cmp.deltaCents < 0 ? "-" : "+";
  return (
    <div className="flex flex-col gap-1">
      <p className="font-mono text-4xl leading-none font-bold tracking-tight">
        {money(model.hero.madeCents)}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm">
        <span>
          {model.hero.orderCount}{" "}
          {model.hero.orderCount === 1 ? "order" : "orders"}
        </span>
        {cmp && (
          <>
            <span className="text-muted-foreground" aria-hidden="true">
              ·
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums",
                cmp.deltaCents < 0
                  ? "bg-status-cancelled/12 text-status-cancelled"
                  : "bg-success/12 text-success",
              )}
            >
              {cmp.deltaCents < 0 ? (
                <ArrowDown aria-hidden="true" className="size-3" />
              ) : (
                <ArrowUp aria-hidden="true" className="size-3" />
              )}
              {`${sign}${money(Math.abs(cmp.deltaCents))}`}
            </span>
            <span className="text-muted-foreground">
              {lastDay
                ? `vs your last day out, ${cmp.otherLabel}`
                : `vs last week, ${cmp.otherLabel}`}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={toggle}
              className="text-muted-foreground pointer-coarse:min-h-11"
            >
              Change
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function MoneyTab({ model }: { model: OverviewModel }) {
  return (
    <div className="flex flex-col gap-4">
      {model.claimed && (
        <Alert>
          <CircleAlert aria-hidden="true" />
          <AlertTitle>
            {model.claimed.count}{" "}
            {model.claimed.count === 1 ? "customer says" : "customers say"} they
            paid
          </AlertTitle>
          <AlertDescription>
            <p>
              Find the reference in your bank app, then tap Check payment on the
              board.
            </p>
            <Button asChild className="mt-3 pointer-coarse:min-h-11">
              <PendingLink href={model.claimed.href}>
                Check these orders
              </PendingLink>
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <div className={GROUP}>
        {model.money.map((row) => (
          <PendingLink
            key={row.key}
            href={row.href}
            className={cn(ROW, "hover:bg-muted/50")}
          >
            <span className="flex-1">
              <span className="block font-semibold">{row.label}</span>
              <span className="block text-sm text-muted-foreground">
                {row.note}
              </span>
            </span>
            <span
              className={cn("font-mono font-bold tabular-nums", TONE[row.tone])}
            >
              {money(row.cents)}
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-4 text-muted-foreground"
            />
          </PendingLink>
        ))}
      </div>
    </div>
  );
}

function SoldRow({ item }: { item: SoldView }) {
  return (
    <div className={ROW}>
      <div className="flex-1">
        <p className="font-semibold">{item.name}</p>
        {item.options && (
          <p className="text-sm text-muted-foreground">{item.options}</p>
        )}
      </div>
      <div className="flex flex-col items-end gap-0.5">
        <p className="font-mono text-lg font-bold">{item.qty}</p>
        <p className="text-sm text-muted-foreground">
          <span className="font-mono">{money(item.cents)}</span>
          {item.usualQty !== null && (
            <>
              {" · usually "}
              <span className="font-mono">{Math.round(item.usualQty)}</span>
              {item.marker && (
                <span
                  className={cn(
                    "ml-1 font-semibold",
                    item.marker.direction === "up"
                      ? "text-success"
                      : "text-status-cancelled",
                  )}
                >
                  {item.marker.direction === "up" ? "↑" : "↓"}{" "}
                  {item.marker.amount}
                </span>
              )}
            </>
          )}
        </p>
      </div>
    </div>
  );
}

function SoldTab({ model }: { model: OverviewModel }) {
  const { items, noSales } = model.sold;
  if (items.length === 0)
    return <EmptyState size="compact" title="Nothing sold." />;
  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-sm text-muted-foreground">
        Compared with your usual (last 4 days out), to help you plan what to
        prep.
      </p>
      <div className={GROUP}>
        {items.map((it) => (
          <SoldRow key={it.name} item={it} />
        ))}
      </div>
      {noSales.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {"No sales: "}
          {noSales.join(", ")}
        </p>
      )}
    </div>
  );
}

function RushBar({ hour, max }: { hour: RushView; max: number }) {
  const width = max > 0 ? Math.round((hour.orders / max) * 100) : 0;
  return (
    <PendingLink
      href={hour.href}
      aria-label={`${hour.label}, ${hour.orders} orders`}
      className="flex min-h-12 items-center gap-3 rounded-md hover:bg-muted/50"
    >
      <span className="w-11 font-mono text-[13px] text-muted-foreground">
        {hour.label}
      </span>
      <span className="h-2.5 flex-1 rounded-full bg-muted" aria-hidden="true">
        <span
          className={cn(
            "block h-2.5 rounded-full",
            hour.slow ? "bg-primary" : "bg-secondary",
          )}
          style={{ width: `${width}%` }}
        />
      </span>
      <span className="w-36 text-right text-sm">
        <span className="font-mono font-bold">{hour.orders}</span>
        {hour.waitMin !== null && (
          <span
            className={cn(
              hour.slow
                ? "font-semibold text-status-claimed"
                : "text-muted-foreground",
            )}
          >
            {` · waited up to ${Math.max(1, Math.round(hour.waitMin))} min`}
          </span>
        )}
      </span>
    </PendingLink>
  );
}

function RushTab({ model }: { model: OverviewModel }) {
  const { hours, sentence } = model.rush;
  const max = Math.max(0, ...hours.map((h) => h.orders));
  return (
    <div className="flex flex-col gap-3">
      <p>{sentence}</p>
      {hours.length > 0 && (
        <div className={cn(GROUP, "px-4 py-1.5")}>
          {hours.map((h) => (
            <RushBar key={h.hour} hour={h} max={max} />
          ))}
        </div>
      )}
      <p className="text-[13px] text-muted-foreground">
        Orders per hour · longest wait from order to ready
      </p>
    </div>
  );
}

export function Overview({ model }: { model: OverviewModel }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1 self-start">
          <DatePicker model={model} />
          <TouchInfoTooltip
            content={BUSINESS_DAY_HINT}
            ariaLabel="About business days"
            trigger="tap"
          />
        </div>
        <Hero model={model} />
      </div>
      <Tabs defaultValue="money">
        <TabsList className="w-full">
          <TabsTrigger value="money" className="pointer-coarse:min-h-11">
            Money
          </TabsTrigger>
          <TabsTrigger value="sold" className="pointer-coarse:min-h-11">
            What sold
          </TabsTrigger>
          <TabsTrigger value="rush" className="pointer-coarse:min-h-11">
            Rush
          </TabsTrigger>
        </TabsList>
        <TabsContent value="money" className="mt-4">
          <MoneyTab model={model} />
        </TabsContent>
        <TabsContent value="sold" className="mt-4">
          <SoldTab model={model} />
        </TabsContent>
        <TabsContent value="rush" className="mt-4">
          <RushTab model={model} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
