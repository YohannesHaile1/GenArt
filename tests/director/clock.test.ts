import { describe, expect, it } from "vitest";
import { FakeClock } from "../../src/director/clock";

describe("FakeClock", () => {
  it("sleep resolves only after advance and now() advances", async () => {
    const c = new FakeClock();
    expect(c.now()).toBe(0);
    let done = false;
    void c.sleep(100).then(() => { done = true; });
    c.advance(99);
    await Promise.resolve();
    expect(done).toBe(false);
    c.advance(1);
    await Promise.resolve();
    expect(done).toBe(true);
    expect(c.now()).toBe(100);
  });

  it("resolves due sleepers in order", async () => {
    const c = new FakeClock();
    const order: number[] = [];
    void c.sleep(50).then(() => order.push(50));
    void c.sleep(20).then(() => order.push(20));
    c.advance(100);
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual([20, 50]);
  });
});
