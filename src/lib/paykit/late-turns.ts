// Whose turn it is among orders too many to check at once: a cursor per lane
// that walks the list, so no candidate costs a database call just to be passed
// over. It is kept by creation time, not position, because orders join and
// leave the list between runs. Per server instance: a new one starts anywhere,
// so that instances which do not live long still spread their checks.

type Candidate = { id: string; created_at: string };

const cursors = new Map<string, string>();

const keyOf = (candidate: Candidate) =>
  `${candidate.created_at} ${candidate.id}`;

/** The next `count` of `candidates` (oldest first) after the lane's cursor. */
export function nextTurns<T extends Candidate>(
  lane: string,
  candidates: T[],
  count: number,
): T[] {
  const cursor = cursors.get(lane);
  // eslint-disable-next-line sonarjs/pseudo-random -- only spreads checks, nothing secret rests on it
  let start = Math.floor(Math.random() * candidates.length);
  if (cursor !== undefined) {
    const after = candidates.findIndex((c) => keyOf(c) > cursor);
    start = Math.max(after, 0);
  }
  return [...candidates.slice(start), ...candidates.slice(0, start)].slice(
    0,
    count,
  );
}

export function passTurn(lane: string, candidate: Candidate): void {
  cursors.set(lane, keyOf(candidate));
}

export function resetTurns(): void {
  cursors.clear();
}
