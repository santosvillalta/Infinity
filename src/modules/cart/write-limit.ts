/**
 * R-236 (docs/03-funcionalidades/R-236_LIMITE_CARRINHO.md): alterações seguidas no carrinho (adicionar, mudar quantidade) e, em contador
 * PRÓPRIO, o "Comprar agora" — cliques no + não podem impedir ninguém de comprar. Conferido na server action, ANTES de qualquer
 * transação. Por IP confiável e por carrinho; sem IP confiável, só por carrinho (um balde comum trancaria todos). Em memória, para uma
 * instância, como o do cupom.
 */
import { createRateLimiter } from "@/lib/rate-limit";
import { ValidationError } from "@/lib/errors";
import { checkoutConfig } from "@config/checkout";
import { CART_TOKEN, couponIpKey } from "./cart.service";

export const CART_TOO_MANY = "Muitas alterações seguidas no carrinho. Aguarde um instante e tente de novo.";

// os contadores da loja ficam numa memória só: quem separa um do outro é o começo da chave (`prefix`)
const limiters = (prefix: string) => ({ prefix, cart: createRateLimiter(checkoutConfig.cartWrites.perCart), ip: createRateLimiter(checkoutConfig.cartWrites.perIp) });
const changes = limiters("gravacao");
const buyNow = limiters("comprar");

/** `ip` = `trustedRequestIp()`. A recusa por IP não gasta o limite do carrinho. */
function assertWrite(limiter: ReturnType<typeof limiters>, token: string, ip: string | null) {
  // IPv6 conta por /64 (a mesma chave do limite do cupom); `ip-indisponivel:…` = não há IP confiável nesta requisição
  if (ip && !ip.startsWith("ip-indisponivel") && !limiter.ip.hit(`${limiter.prefix}:ip:${couponIpKey(ip)}`).allowed) throw new ValidationError(CART_TOO_MANY, "cart");
  // cookie fora do formato que a loja emite não cria balde próprio: dividem um só
  if (!limiter.cart.hit(`${limiter.prefix}:carrinho:${CART_TOKEN.test(token) ? token : "fora-do-formato"}`).allowed) throw new ValidationError(CART_TOO_MANY, "cart");
}

export const assertCartWrite = (token: string, ip: string | null) => assertWrite(changes, token, ip);
/** O botão também grava, então também tem teto — só que separado do das alterações. */
export const assertBuyNow = (token: string, ip: string | null) => assertWrite(buyNow, token, ip);
