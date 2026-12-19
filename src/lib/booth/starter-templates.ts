import { z } from "zod";
import { sampleMenuItems } from "@/lib/booth/sample-menu";
import { vendorSchema } from "@/lib/schemas";
import type { MenuItem, OptionGroup } from "@/lib/types";

export const STARTER_TEMPLATE_KEYS = [
  "drinks",
  "food",
  "services",
  "merch",
  "other",
] as const;

export type StarterTemplateKey = (typeof STARTER_TEMPLATE_KEYS)[number];

export const DEFAULT_STARTER_TEMPLATE: StarterTemplateKey = "drinks";

export const onboardingInputSchema = vendorSchema.extend({
  boothType: z.enum(STARTER_TEMPLATE_KEYS),
});

export type OnboardingInput = z.infer<typeof onboardingInputSchema>;

export const STARTER_TEMPLATE_META: Record<
  StarterTemplateKey,
  { label: string; description: string }
> = {
  drinks: { label: "Drinks", description: "Coffee, tea, juice" },
  food: { label: "Food", description: "Meals, snacks, bakes" },
  services: { label: "Design & services", description: "Custom work, jobs" },
  merch: { label: "Merch", description: "Apparel, prints, goods" },
  other: { label: "Something else", description: "Any other item" },
};

function group(
  label: string,
  choices: Array<[label: string, priceDeltaCents?: number]>,
): OptionGroup {
  return {
    id: crypto.randomUUID(),
    label,
    choices: choices.map(([choiceLabel, price_delta_cents]) => ({
      id: crypto.randomUUID(),
      label: choiceLabel,
      ...(price_delta_cents ? { price_delta_cents } : {}),
    })),
  };
}

function item(
  name: string,
  description: string,
  price_cents: number,
  option_groups: OptionGroup[],
): MenuItem {
  return {
    id: crypto.randomUUID(),
    name,
    description,
    price_cents,
    available: true,
    option_groups,
  };
}

const BUILDERS = {
  drinks: () =>
    sampleMenuItems().map((sample) => ({
      ...sample,
      option_groups: [
        group("Sugar level", [["Normal"], ["Less sugar"], ["No sugar"]]),
      ],
    })),
  food: () => {
    const spice = () => group("Spice level", [["Mild"], ["Medium"], ["Hot"]]);
    return [
      item("Nasi lemak", "Rice with sambal, egg and sides.", 650, [spice()]),
      item("Fried noodles", "Wok-fried noodles with greens.", 600, [spice()]),
      item("Curry puff", "Flaky pastry with a savoury filling.", 200, [
        spice(),
      ]),
      item("Fried chicken", "Crispy chicken, served hot.", 550, [spice()]),
    ];
  },
  services: () => {
    const turnaround = () =>
      group("Turnaround", [
        ["Standard (5 days)"],
        ["Rush (2 days)", 2000],
        ["Same day", 5000],
      ]);
    return [
      item("Logo design", "A custom logo with two revisions.", 15000, [
        turnaround(),
      ]),
      item("Poster design", "One print-ready poster.", 8000, [turnaround()]),
      item("Social media pack", "Five matching post templates.", 12000, [
        turnaround(),
      ]),
    ];
  },
  merch: () => {
    const size = () => group("Size", [["S"], ["M"], ["L"], ["XL", 200]]);
    return [
      item("T-shirt", "Soft cotton tee with our print.", 3500, [size()]),
      item("Hoodie", "Warm pullover hoodie.", 6500, [size()]),
      item("Tote bag", "Sturdy canvas tote.", 2000, [
        group("Colour", [["Natural"], ["Black"]]),
      ]),
      item("Sticker pack", "Five vinyl stickers.", 800, [
        group("Pack", [["Assorted"], ["Single design"]]),
      ]),
    ];
  },
  other: () => [
    item("Item one", "Describe this item.", 500, [
      group("Option", [["Standard"], ["Large", 200]]),
    ]),
    item("Item two", "Describe this item.", 800, [
      group("Option", [["Standard"], ["Large", 200]]),
    ]),
    item("Item three", "Describe this item.", 1200, [
      group("Option", [["Standard"], ["Large", 200]]),
    ]),
  ],
} satisfies Record<StarterTemplateKey, () => MenuItem[]>;

/**
 * The starter menu for a booth type. Ids are fresh on every call so two
 * booths never share item or option ids.
 */
export function starterMenuItems(key: StarterTemplateKey): MenuItem[] {
  switch (key) {
    case "drinks":
      return BUILDERS.drinks();
    case "food":
      return BUILDERS.food();
    case "services":
      return BUILDERS.services();
    case "merch":
      return BUILDERS.merch();
    case "other":
      return BUILDERS.other();
    default: {
      const unreachable: never = key;
      throw new Error(`Unknown starter template: ${String(unreachable)}`);
    }
  }
}
