import { describe, expect, it } from "vitest";
import { PAYMENT_LABELS } from "@/lib/vendor-orders/display";
import {
  dropPartialOldestDay,
  groupByBusinessDay,
  matchesStatementSearch,
  paginateDays,
  statementCsv,
  type StatementRow,
} from "@/lib/vendor-orders/statement";

let n = 0;
function row(over: Partial<StatementRow> = {}): StatementRow {
  n += 1;
  return {
    id: `o${n}`,
    booth_id: "b1",
    order_number: String(n),
    customer_name: "Ann",
    items: [{ menuItemId: "m1", name: "Kopi", quantity: 2, price_cents: 150 }],
    status: "completed",
    total_cents: 300,
    payment_status: "confirmed",
    payment_method_kind: "paynow",
    discount_cents: 0,
    created_at: "2026-06-10T10:00:00.000Z",
    ...over,
  };
}

describe("groupByBusinessDay", () => {
  it("keeps orders before 04:00 SGT with the previous evening", () => {
    const late = row({ created_at: "2026-06-10T18:30:00.000Z" });
    const evening = row({ created_at: "2026-06-10T12:00:00.000Z" });
    const next = row({ created_at: "2026-06-10T20:30:00.000Z" });
    const days = groupByBusinessDay([next, late, evening]);
    expect(days.map((d) => d.day)).toEqual(["2026-06-11", "2026-06-10"]);
    expect(days[1].rows).toHaveLength(2);
  });

  it("pins unpaid and to-check orders first and totals received and pending", () => {
    const paid = row({ total_cents: 1000 });
    const counter = row({
      total_cents: 200,
      payment_status: "not_required",
      payment_method_kind: null,
    });
    const check = row({ total_cents: 300, payment_status: "claimed" });
    const unpaid = row({ total_cents: 400, payment_status: "pending" });
    const cancelled = row({ status: "cancelled", payment_status: "pending" });
    const [day] = groupByBusinessDay([paid, counter, check, unpaid, cancelled]);
    expect(day.rows.slice(0, 2)).toEqual([check, unpaid]);
    expect(day.rows).toContain(cancelled);
    expect(day.receivedCents).toBe(1200);
    expect(day.pendingCents).toBe(700);
  });
});

describe("paginateDays", () => {
  it("keeps whole-day totals on a day split across pages", () => {
    const rows = [row(), row(), row()];
    const days = groupByBusinessDay(rows);
    const page2 = paginateDays(days, 2, 2);
    expect(page2.total).toBe(3);
    expect(page2.days).toHaveLength(1);
    expect(page2.days[0].rows).toHaveLength(1);
    expect(page2.days[0].receivedCents).toBe(900);
  });
});

describe("matchesStatementSearch", () => {
  const r = row({ order_number: "42", customer_name: "Bob", total_cents: 450 });

  it("matches the shown number, name, item and amount", () => {
    expect(matchesStatementSearch(r, "7", "7")).toBe(true);
    expect(matchesStatementSearch(r, "bob", null)).toBe(true);
    expect(matchesStatementSearch(r, "kop", null)).toBe(true);
    expect(matchesStatementSearch(r, "4.50", null)).toBe(true);
    expect(matchesStatementSearch(r, "S$4.5", null)).toBe(true);
  });

  it("finds an order by its bank reference on the right SGT day only", () => {
    const o = row({ created_at: "2026-12-17T16:30:00Z" });
    for (const q of ["007-18DEC", "007-18dec", "#007 18DEC", "7-18dec"])
      expect(matchesStatementSearch(o, q, "007")).toBe(true);
    expect(matchesStatementSearch(o, "007-17DEC", "007")).toBe(false);
    expect(matchesStatementSearch(o, "008-18DEC", "007")).toBe(false);
  });

  it("finds a payment-first order by its pay code, with or without the date", () => {
    const o = row({
      order_number: null,
      pay_code: "KTQD",
      created_at: "2026-12-17T16:30:00Z",
    });
    for (const q of ["KTQD", "ktqd", "KTQD-18DEC", "ktqd-18dec", "#ktqd 18Dec"])
      expect(matchesStatementSearch(o, q, null)).toBe(true);
    expect(matchesStatementSearch(o, "KTQD-17DEC", null)).toBe(false);
    expect(matchesStatementSearch(o, "ktq", null)).toBe(false);
    expect(matchesStatementSearch(o, "ABCD", null)).toBe(false);
  });

  it("rejects what is not there", () => {
    expect(matchesStatementSearch(r, "teh", "1")).toBe(false);
    expect(matchesStatementSearch(r, "9.99", "1")).toBe(false);
  });
});

describe("statementCsv", () => {
  it("writes one line per order with SGT time, escaping and formula guarding", () => {
    const csv = statementCsv(
      [
        row({
          customer_name: '=cmd,"x"',
          created_at: "2026-06-10T18:30:00.000Z",
          total_cents: 450,
          payment_method_kind: null,
          payment_status: "not_required",
          discount_cents: 50,
        }),
      ],
      PAYMENT_LABELS,
      () => "12",
      () => "=Cart, A",
    );
    const [header, line] = csv.split("\n");
    expect(header).toBe(
      "Order,Date,Time (SGT),Customer,Items,Method,Status,Payment,Amount (SGD),Booth,Discount (SGD)",
    );
    expect(line).toBe(
      `12,2026-06-11,02:30,"'=cmd,""x""",2 x Kopi,Not paid online,completed,No payment due,4.50,"'=Cart, A",0.50`,
    );
  });
});

describe("dropPartialOldestDay", () => {
  it("leaves out the oldest, possibly cut, day", () => {
    const a = row({ created_at: "2026-06-11T10:00:00.000Z" });
    const b = row({ created_at: "2026-06-10T10:00:00.000Z" });
    expect(dropPartialOldestDay([a, b])).toEqual([a]);
  });

  it("keeps a single day whole", () => {
    const a = row();
    expect(dropPartialOldestDay([a])).toEqual([a]);
    expect(dropPartialOldestDay([])).toEqual([]);
  });
});
