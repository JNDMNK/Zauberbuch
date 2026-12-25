const queues = new Map<string, Promise<unknown>>();

/**
 * Je Geschichte nacheinander: zwei Spieler nehmen nie denselben Gegenstand (Behälter, Briefe), und zwei schnelle Klicks
 * überschreiben sich nicht gegenseitig im Bogen.
 */
export async function inTurn<T>(storyId: string, fn: () => Promise<T>): Promise<T> {
  const run = (queues.get(storyId) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => undefined);
  queues.set(storyId, tail);
  try {
    return await run;
  } finally {
    if (queues.get(storyId) === tail) queues.delete(storyId);
  }
}
