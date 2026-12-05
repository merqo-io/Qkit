const MAX_DISPLAY_NAME_CHARS = 12;

// A public TV shows this beside a number, so only a first-name-sized token
// leaves the server: never the full name a customer typed.
export function formatDisplayName(
  name: string | null | undefined,
): string | undefined {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  if (first === "") return undefined;
  const chars = Array.from(first);
  if (chars.length <= MAX_DISPLAY_NAME_CHARS) return first;
  return `${chars.slice(0, MAX_DISPLAY_NAME_CHARS).join("")}…`;
}
