/** Share only unfinished reads. Completed values are never cached. */
export class PendingReads {
  private pending = new Map<string, Promise<unknown>>();

  run<T>(key: string, read: () => Promise<T>): Promise<T> {
    let task = this.pending.get(key) as Promise<T> | undefined;
    if (!task) {
      // Enqueue immediately so reads cannot move past a subsequent write.
      task = read();
      this.pending.set(key, task);
      const completed = task;
      const cleanup = () => {
        if (this.pending.get(key) === completed) this.pending.delete(key);
      };
      void task.then(cleanup, cleanup);
    }
    // Callers may sort/edit results. Never share mutable response objects.
    return task.then(value => structuredClone(value));
  }

  clear() {
    this.pending.clear();
  }
}
