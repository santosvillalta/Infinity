/**
 * R-232 — porta de entrada das rotas públicas do link: limite por IP antes de consultar. Folgado para quem abre um link que vale;
 * apertado para código que nunca existiu. Sem IP confiável não há balde comum (trancaria todos).
 */
import { createRateLimiter } from "@/lib/rate-limit";
import { couponIpKey } from "@/modules/cart/cart.service";
import { sharedCartConfig } from "@config/shared-cart";
import { activeSharedCartId, sharedCartCodeExists, viewSharedCart } from "./shared-cart.service";

const limiters = {
  view: createRateLimiter(sharedCartConfig.limits.view),
  image: createRateLimiter(sharedCartConfig.limits.image),
  unknown: createRateLimiter(sharedCartConfig.limits.unknownCode),
};

export type PublicLink<T> =
  | { kind: "ok"; view: T }
  | { kind: "gone" }
  | { kind: "busy" };

/** A página (com os itens) e a imagem (só o id do link) passam pela mesma porta. */
export const openSharedPage = (code: string, ip: string | null) => open(code, ip, "view", viewSharedCart);
export const openSharedImage = (code: string, ip: string | null) => open(code, ip, "image", activeSharedCartId);

async function open<T>(code: string, ip: string | null, what: "view" | "image", load: (code: string) => Promise<T | null>): Promise<PublicLink<T>> {
  const key = ip && !ip.startsWith("ip-indisponivel") ? `separado:${couponIpKey(ip)}` : null;
  if (key) {
    if (!limiters[what].hit(`${what}:${key}`).allowed) return { kind: "busy" };
    if (!limiters.unknown.peek(key).allowed) return { kind: "busy" };
  }
  const view = await load(code);
  if (view) return { kind: "ok", view };
  // só o código que NUNCA existiu conta (BAIXA 2): abrir de novo um link vencido ou desligado não prejudica os que valem. A resposta é a mesma.
  if (key && !(await sharedCartCodeExists(code))) limiters.unknown.hit(key);
  return { kind: "gone" };
}
