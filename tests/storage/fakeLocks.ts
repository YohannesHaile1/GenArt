// Test support: an in-memory stand-in for navigator.locks, shared by "tabs" in one test.
export class FakeLockManager {
  private held = new Map<string, () => void>();
  request(name: string, opts: { mode: "exclusive"; ifAvailable: true }, cb: (lock: unknown) => Promise<void>): Promise<unknown> {
    void opts;
    if (this.held.has(name)) return cb(null);
    let drop = () => {};
    const dropped = new Promise<void>((r) => (drop = r));
    this.held.set(name, drop);
    const done = Promise.race([cb({ name }), dropped]);
    return done.finally(() => {
      if (this.held.get(name) === drop) this.held.delete(name);
    });
  }
  async query(): Promise<{ held: { name: string }[] }> {
    return { held: [...this.held.keys()].map((name) => ({ name })) };
  }
  /** The tab holding these locks went away. */
  dropAll(): void {
    const drops = [...this.held.values()];
    this.held.clear();
    for (const d of drops) d();
  }
}
