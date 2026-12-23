import { describe, expect, it } from "vitest";
import { orderLabels } from "./labels";

describe("order label expansion", () => {
  it("expands mixed quantities and retains chosen options per unit", () => {
    expect(
      orderLabels([
        {
          name: "Kopi",
          quantity: 2,
          options: [{ group: "Sugar", choice: "Less" }],
        },
        { name: "Toast", quantity: 1 },
      ]),
    ).toEqual([
      { item_name: "Kopi", item_options: "Sugar: Less" },
      { item_name: "Kopi", item_options: "Sugar: Less" },
      { item_name: "Toast" },
    ]);
  });
  it("does not turn an empty walk-up order into a label", () =>
    expect(orderLabels([])).toEqual([]));
  it.each(
    [
      null,
      {},
      [{ name: "Tea", quantity: 0 }],
      [{ name: "Tea", quantity: -1 }],
      [{ name: "Tea", quantity: 1.5 }],
      [{ name: "Tea", quantity: "2" }],
      [{ name: "Tea", quantity: 101 }],
      [
        { name: "Tea", quantity: 51 },
        { name: "Kopi", quantity: 50 },
      ],
      [{ name: " ", quantity: 1 }],
    ].map((items) => ({ items })),
  )("rejects malformed and oversized snapshots", ({ items }) =>
    expect(orderLabels(items)).toBeNull(),
  );
  it("allows exactly 100 units", () =>
    expect(orderLabels([{ name: "Tea", quantity: 100 }])).toHaveLength(100));
  const withOptions = (total: number) => [
    {
      name: "Tea",
      quantity: 1,
      options: [{ group: "g", choice: "x".repeat(total - 3) }],
    },
  ];
  it("passes options of exactly 240 characters intact", () =>
    expect(orderLabels(withOptions(240))?.[0].item_options).toHaveLength(240));
  it("shortens one item's long options with an ellipsis and keeps the rest", () => {
    const labels = orderLabels([
      ...withOptions(241),
      { name: "Kopi", quantity: 1 },
    ]);
    expect(labels?.[0].item_options).toBe(`g: ${"x".repeat(236)}\u2026`);
    expect(labels?.[0].item_options).toHaveLength(240);
    expect(labels?.[1]).toEqual({ item_name: "Kopi" });
  });
  it("does not cut a surrogate pair in half", () => {
    const [label] = orderLabels([
      {
        name: "Tea",
        quantity: 1,
        options: [{ group: "g", choice: `${"x".repeat(235)}\u{1F375}yy` }],
      },
    ])!;
    expect(label.item_options).toBe(`g: ${"x".repeat(235)}\u2026`);
  });
  it("shortens a name printkit would refuse", () =>
    expect(
      orderLabels([{ name: "n".repeat(161), quantity: 1 }])?.[0].item_name,
    ).toBe(`${"n".repeat(159)}\u2026`));
});
