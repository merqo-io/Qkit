/** How long the menu waits for a read it can do without. */
const OPTIONAL_READ_MS = 2500;

/** `work`, or `fallback` when it fails or takes too long, so an extra on a page
 * never holds up the page itself. */
export async function withDeadline<T>(
  work: Promise<T>,
  fallback: T,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      console.error(`${label} timed out`);
      resolve(fallback);
    }, OPTIONAL_READ_MS);
  });
  try {
    return await Promise.race([work, late]);
  } catch {
    console.error(`${label} request failed`);
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
