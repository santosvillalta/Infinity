/**
 * R-236 (docs/03-funcionalidades/R-236_LIMITE_CARRINHO.md): alterações seguidas no carrinho (adicionar, comprar agora, mudar quantidade).
 * Conferido na server action, ANTES de qualquer transação. Por IP confiável e por carrinho; sem IP confiável, só por carrinho (um balde
 * comum trancaria todos). Em memória, para uma instância, como o do cupom.
 */
import { createRateLimiter } from "@/lib/rate-limit";
import { ValidationError } from "@/lib/errors";
import { checkoutConfig } from "@config/checkout";
import { CART_TOKEN, couponIpKey } from "./cart.service";

export const CART_TOO_MANY = "Muitas alterações seguidas no carrinho. Aguarde um instante e tente de novo.";

const cartLimiter = createRateLimiter(checkoutConfig.cartWrites.perCart);
const ipLimiter = createRateLimiter(checkoutConfig.cartWrites.perIp);

/** `ip` = `trustedRequestIp()`. A recusa por IP não gasta o limite do carrinho. */
export function assertCartWrite(token: string, ip: string | null) {
  // IPv6 conta por /64 (a mesma chave do limite do cupom); `ip-indisponivel:…` = não há IP confiável nesta requisição
  if (ip && !ip.startsWith("ip-indisponivel") && !ipLimiter.hit(`gravacao:ip:${couponIpKey(ip)}`).allowed) throw new ValidationError(CART_TOO_MANY, "cart");
  // cookie fora do formato que a loja emite não cria balde próprio: dividem um só
  if (!cartLimiter.hit(`gravacao:carrinho:${CART_TOKEN.test(token) ? token : "fora-do-formato"}`).allowed) throw new ValidationError(CART_TOO_MANY, "cart");
}
