/** Route parameters other than Discord's major resources share a rate bucket. */
export function rateRoute(method: string, path: string) {
  const parts = path.split("?")[0].replace(/^\/api\/v10/, "").split("/");
  const major = ["channels", "guilds", "webhooks"].includes(parts[1]) ? parts[1] + ":" + parts[2] : "";
  const route = parts.map((part, index) => /^\d+$/.test(part) && !(index === 2 && major) ? ":id" : part).join("/");
  return { route: method + " " + route, major };
}

export class RateLimits {
  private buckets = new Map<string, string>();
  private resets = new Map<string, number>();
  private global = 0;
  private now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }

  delay(method: string, path: string) {
    const { route } = rateRoute(method, path);
    return Math.max(0, this.global - this.now(), (this.resets.get(this.buckets.get(route) || route) || 0) - this.now());
  }

  observe(method: string, path: string, status: number, headers: Headers, body?: { retry_after?: unknown; global?: unknown }) {
    const { route, major } = rateRoute(method, path);
    const bucket = headers.get("x-ratelimit-bucket");
    if (bucket) {
      const key = bucket + ":" + major;
      const previous = this.resets.get(this.buckets.get(route) || route) || 0;
      this.buckets.set(route, key);
      if (previous > this.now()) this.resets.set(key, Math.max(previous, this.resets.get(key) || 0));
    }
    const key = this.buckets.get(route) || route;
    const positive = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : 0; };
    const seconds = status === 429
      ? Math.max(positive(body?.retry_after), positive(headers.get("retry-after")), positive(headers.get("x-ratelimit-reset-after"))) || 2
      : headers.get("x-ratelimit-remaining") === "0" ? positive(headers.get("x-ratelimit-reset-after")) : 0;
    if (seconds) {
      const until = this.now() + Math.min(seconds * 1000 + 50, 2147483647);
      if (status === 429 && (body?.global === true || headers.get("x-ratelimit-global") === "true" || headers.get("x-ratelimit-scope") === "global"))
        this.global = Math.max(this.global, until);
      else this.resets.set(key, Math.max(this.resets.get(key) || 0, until));
    }
    for (const [key, until] of this.resets) if (until <= this.now()) this.resets.delete(key);
  }

  async wait(method: string, path: string, signals: (AbortSignal | undefined)[]) {
    const active = signals.filter((s): s is AbortSignal => !!s);
    for (;;) {
      active.forEach(signal => signal.throwIfAborted());
      const delay = this.delay(method, path);
      if (!delay) return;
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => { clearTimeout(timer); active.forEach(signal => signal.removeEventListener("abort", cancel)); };
        const cancel = () => { cleanup(); reject(new DOMException("İstek durduruldu.", "AbortError")); };
        const timer = setTimeout(() => { cleanup(); resolve(); }, delay);
        active.forEach(signal => signal.addEventListener("abort", cancel, { once: true }));
      });
    }
  }
}
