/**
 * TOTP do painel (B1 — R-02): RFC 6238 sobre o HOTP da RFC 4226, só com `node:crypto` (sem dependência nova).
 * HMAC-SHA1, 6 dígitos, passo de 30 s — o padrão que todo aplicativo autenticador entende. Puro: sem banco, sem relógio
 * implícito (quem chama passa o instante). O anti-repetição (passo já usado) fica no serviço, que guarda o último passo aceito.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const TOTP = { digits: 6, periodSec: 30, window: 1, secretBytes: 20 } as const;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** base32 (RFC 4648) sem preenchimento. */
export function base32Encode(buf: Uint8Array): string {
  let bits = 0; let value = 0; let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** base32 tolerante ao que a pessoa digita/copia: minúsculas, espaços e "=" finais. Caractere fora do alfabeto → erro. */
export function base32Decode(input: string): Buffer {
  const clean = input.replace(/[\s=]/g, "").toUpperCase();
  let bits = 0; let value = 0; const out: number[] = [];
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error("base32 inválido");
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** Segredo novo: 160 bits aleatórios (RFC 4226 §4), em base32. */
export const generateTotpSecret = () => base32Encode(randomBytes(TOTP.secretBytes));

/** "ABCD EFGH …" — para digitar no aplicativo quando a câmera não lê o QR. */
export const formatSecretForHumans = (secret: string) => (secret.match(/.{1,4}/g) ?? []).join(" ");

/** HOTP (RFC 4226 §5.3): HMAC-SHA1 do contador em 8 bytes big-endian + truncamento dinâmico. */
export function hotp(secret: Buffer, counter: number | bigint, digits: number = TOTP.digits): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(msg).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

/** Passo TOTP (contador) de um instante em ms. */
export const totpStep = (nowMs: number, periodSec: number = TOTP.periodSec) => Math.floor(nowMs / 1000 / periodSec);

/** Código do instante `nowMs` para um segredo base32. */
export const totpCode = (secretB32: string, nowMs: number) => hotp(base32Decode(secretB32), totpStep(nowMs));

/**
 * Confere um código digitado: aceita o passo atual e ±`window` (relógio do celular um pouco fora). Devolve o PASSO que bateu
 * (para o anti-repetição) ou null. Espaços no meio são ignorados; qualquer outra coisa que não sejam 6 dígitos não vale.
 * Comparação em tempo constante.
 */
export function matchTotp(secretB32: string, code: string, nowMs: number, window: number = TOTP.window): number | null {
  const typed = code.replace(/\s/g, "");
  if (!/^\d+$/.test(typed) || typed.length !== TOTP.digits) return null;
  let secret: Buffer;
  try { secret = base32Decode(secretB32); } catch { return null; }
  const now = totpStep(nowMs);
  let found: number | null = null;
  for (let s = now - window; s <= now + window; s++) {
    // percorre todos os passos (sem sair cedo): o tempo não diz qual passo bateu
    if (timingSafeEqual(Buffer.from(hotp(secret, s)), Buffer.from(typed)) && found === null) found = s;
  }
  return found;
}

/** Endereço que o QR code carrega (formato "Key Uri" dos aplicativos autenticadores). */
export function otpauthUri(p: { secret: string; account: string; issuer: string }): string {
  const issuer = encodeURIComponent(p.issuer);
  return `otpauth://totp/${issuer}:${encodeURIComponent(p.account)}?secret=${p.secret}&issuer=${issuer}&algorithm=SHA1&digits=${TOTP.digits}&period=${TOTP.periodSec}`;
}
