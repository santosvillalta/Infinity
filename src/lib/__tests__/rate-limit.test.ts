import { describe, expect, it } from "vitest";
import { createRateLimiter } from "../rate-limit";

describe("rate-limit", () => {
  it("bloqueia a partir de max+1 e libera após a janela", () => {
    let t = 0;
    const rl = createRateLimiter({ max: 3, windowMs: 1000, now: () => t });
    expect(rl.hit("a").allowed).toBe(true); expect(rl.hit("a").allowed).toBe(true); expect(rl.hit("a").allowed).toBe(true);
    const blocked = rl.hit("a"); expect(blocked.allowed).toBe(false); expect(blocked.retryAfterSeconds).toBe(1);
    expect(rl.hit("b").allowed).toBe(true);
    t = 1001; expect(rl.hit("a").allowed).toBe(true);
  });
});
