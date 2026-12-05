/** Bounded workers for independent reads; cancellation stops scheduling new work. */
export async function forEachConcurrent<T>(
  items: readonly T[],
  concurrency: number,
  signal: AbortSignal,
  visit: (item: T) => Promise<void>,
): Promise<void> {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1)
    throw Error("Geçersiz eşzamanlı işlem sınırı.");
  let next = 0;
  async function worker() {
    while (!signal.aborted && next < items.length) {
      const item = items[next++];
      await visit(item);
    }
  }
  await Promise.all(Array.from({length: Math.min(concurrency, items.length)}, worker));
}
