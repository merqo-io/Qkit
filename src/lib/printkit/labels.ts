import { z } from "zod";

const MAX_ORDER_LABELS = 100;
// printkit's label_batch maxima. Longer text is shortened: one long item must
// not cost the order every label.
const MAX_NAME_LENGTH = 160;
const MAX_OPTIONS_LENGTH = 240;
const itemsSchema = z
  .array(
    z.object({
      name: z.string().trim().min(1),
      quantity: z.number().int().min(1).max(MAX_ORDER_LABELS),
      options: z
        .array(z.object({ group: z.string(), choice: z.string() }))
        .optional(),
    }),
  )
  .max(MAX_ORDER_LABELS);

function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  // A cut through a surrogate pair would leave half a character.
  const head = text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "");
  return `${head}…`;
}

/** Every stored item unit is labelable; the order snapshot has no drink flag. */
export function orderLabels(
  items: unknown,
): { item_name: string; item_options?: string }[] | null {
  const parsed = itemsSchema.safeParse(items);
  if (!parsed.success) return null;
  if (
    parsed.data.reduce((sum, item) => sum + item.quantity, 0) > MAX_ORDER_LABELS
  )
    return null;
  return parsed.data.flatMap((item) => {
    const options = item.options
      ?.map((option) => `${option.group}: ${option.choice}`)
      .join(", ");
    return Array.from({ length: item.quantity }, () => ({
      item_name: shorten(item.name, MAX_NAME_LENGTH),
      ...(options
        ? { item_options: shorten(options, MAX_OPTIONS_LENGTH) }
        : {}),
    }));
  });
}
