/**
 * Tiny in-memory sliding-window limiter (per key, per process) — enough for the per-attempt / per-user
 * "code run" caps (SR 17). Not shared across processes; the global express-rate-limit stays the outer wall.
 */
export class SlidingWindow {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Record a hit for `key`; returns how many hits remain in the window (−1 when over the limit, not recorded). */
  hit(key: string): number {
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      return -1;
    }
    list.push(now);
    this.hits.set(key, list);
    // Opportunistic cleanup so idle keys don't accumulate forever.
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.some((t) => now - t < this.windowMs)) this.hits.delete(k);
    return this.max - list.length;
  }

  remaining(key: string): number {
    const now = Date.now();
    const n = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs).length;
    return Math.max(0, this.max - n);
  }
}
