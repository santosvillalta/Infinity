/**
 * R-232 — porta de entrada das rotas públicas do link: limite por IP antes de consultar. Folgado para quem abre um link que vale;
 * apertado para código que não existe (ou não vale mais). Sem IP confiável não há balde comum (trancaria todos).
 */
import { createRateLimiter } from "@/lib/rate-limit";
import { couponIpKey } from "@/modules/cart/cart.service";
import { sharedCartConfig } from "@config/shared-cart";
import { viewSharedCart } from "./shared-cart.service";

const limiters = {
  view: createRateLimiter(sharedCartConfig.limits.view),
  image: createRateLimiter(sharedCartConfig.limits.image),
  unknown: createRateLimiter(sharedCartConfig.limits.unknownCode),
};

export type PublicLink =
  | { kind: "ok"; view: NonNullable<Awaited<ReturnType<typeof viewSharedCart>>> }
  | { kind: "gone" }
  | { kind: "busy" };

export async function openPublicLink(code: string, ip: string | null, what: "view" | "image"): Promise<PublicLink> {
  const key = ip && !ip.startsWith("ip-indisponivel") ? `separado:${couponIpKey(ip)}` : null;
  if (key) {
    if (!limiters[what].hit(`${what}:${key}`).allowed) return { kind: "busy" };
    if (!limiters.unknown.peek(key).allowed) return { kind: "busy" };
  }
  const view = await viewSharedCart(code);
  if (view) return { kind: "ok", view };
  if (key) limiters.unknown.hit(key);
  return { kind: "gone" };
}
