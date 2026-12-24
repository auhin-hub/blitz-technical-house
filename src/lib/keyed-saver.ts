/**
 * Save-as-you-type for a table where every row is its own record (Vehicle Spec).
 * One timer PER KEY: with a single shared timer, typing in a second row within
 * half a second silently threw the first row's edit away.
 */
export class KeyedSaver<V> {
  private pending = new Map<string, { value: V; timer: ReturnType<typeof setTimeout> }>();
  constructor(private readonly save: (key: string, value: V, leaving: boolean) => void | Promise<void>, private readonly wait = 500) {}

  touch(key: string, value: V): void {
    const p = this.pending.get(key);
    if (p) clearTimeout(p.timer);
    this.pending.set(key, { value, timer: setTimeout(() => this.send(key, false), this.wait) });
  }

  /** Drop a pending edit (the row was replaced by something newer). */
  cancel(key: string): void {
    const p = this.pending.get(key);
    if (p) { clearTimeout(p.timer); this.pending.delete(key); }
  }

  /** Send everything still waiting. `leaving` = the page is going away. */
  flush(leaving = false): void { for (const key of [...this.pending.keys()]) this.send(key, leaving); }

  has(key: string): boolean { return this.pending.has(key); }

  private send(key: string, leaving: boolean): void {
    const p = this.pending.get(key);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(key);
    void this.save(key, p.value, leaving);
  }
}
