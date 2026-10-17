/**
 * Texto da Expedição que vai para o e-mail "Pedido enviado" (M-2 da revisão independente do #68, 17/10/2026). Transportadora,
 * serviço e código de rastreio são digitados no painel por quem tem `orders.status` (inclusive o papel "atendimento", menor que
 * o admin) e saem no corpo de um e-mail autenticado (SPF/DKIM), ao lado de "digite o código no site da transportadora": texto
 * livre ali vira isca de golpe ("pague a taxa em …", telefone). Só passa o que parece NOME de transportadora/serviço ou CÓDIGO de
 * rastreio: sem endereço de site, e-mail, telefone, quebra de linha, caractere de controle ou de direção de texto.
 * Funções puras. Usadas no cadastro (`orders.service`) e de novo na montagem do e-mail (registros já gravados).
 */
import { z } from "zod";

/** Controle (C0/C1), espaços invisíveis, separadores de linha/parágrafo e caracteres de direção de texto (bidi). */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/;
/** Pedaço de endereço: protocolo, `//`, `www`, `@`, ou "palavra.sufixo" (domínio). "S.A." não casa (sufixo de uma letra). */
const ADDRESS_LIKE = /(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|\bwww\b|@|[a-z0-9]\.[a-z]{2,})/i;

const CARRIER_CHARS = /^[\p{L}\p{N} .,&()/'+-]+$/u;
const CODE_CHARS = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{3,39}$/;
/** No máximo 4 dígitos no nome/serviço ("SEDEX 10", "Loggi 2"): mais que isso parece telefone. */
const MAX_DIGITS_IN_NAME = 4;

/** Nome de transportadora ou de serviço ("Correios", "SEDEX 10", "Transportadora (teste)"). */
export function isSafeCarrierText(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (v.length < 2 || v.length > 60) return false;
  const n = v.normalize("NFKC");                         // "ｗｗｗ．" (largura total) vira "www."
  if (INVISIBLE.test(v) || INVISIBLE.test(n) || !CARRIER_CHARS.test(n)) return false;
  if (ADDRESS_LIKE.test(n)) return false;
  return (n.match(/\d/g) ?? []).length <= MAX_DIGITS_IN_NAME;
}

/** Código de rastreio ("BR123456789BR", "JD0001"): letras, números e poucos separadores. */
export function isSafeTrackingCode(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  const n = v.normalize("NFKC");
  if (INVISIBLE.test(v) || INVISIBLE.test(n) || !CODE_CHARS.test(n)) return false;
  return !ADDRESS_LIKE.test(n);
}

const CARRIER_MESSAGE = "Use só o nome da transportadora ou do serviço: sem endereço de site, e-mail, telefone ou texto de aviso.";
const CODE_MESSAGE = "Código de rastreio: só letras, números e - . / (de 4 a 40 caracteres), sem endereço de site nem texto de aviso.";

/** Campos do cadastro da Expedição (`shipmentInputSchema`). */
export const carrierTextSchema = (min: number, max: number) => z.string().trim().min(min).max(max).refine(isSafeCarrierText, { message: CARRIER_MESSAGE });
export const trackingCodeSchema = z.string().trim().max(60).optional().nullable()
  .refine((v) => !v || isSafeTrackingCode(v), { message: CODE_MESSAGE });
