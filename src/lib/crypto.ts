/**
 * Cifra simétrica para segredos guardados no banco (tokens de integração).
 * AES-256-GCM com chave de `APP_ENCRYPTION_KEY`. Sem chave configurada, nada é gravado em texto puro:
 * a operação falha e o chamador trata como "não configurado".
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "@config/env";

function key() {
  if (!env.APP_ENCRYPTION_KEY) throw new Error("APP_ENCRYPTION_KEY não configurada");
  return createHash("sha256").update(env.APP_ENCRYPTION_KEY).digest();
}

export function encryptJson(value: unknown): Uint8Array<ArrayBuffer> {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  const out = Buffer.concat([iv, cipher.getAuthTag(), data]);
  const copy = new Uint8Array(new ArrayBuffer(out.byteLength));
  copy.set(out);
  return copy;
}

export function decryptJson<T>(payload: Buffer | Uint8Array | null | undefined): T | null {
  if (!payload || payload.length < 29) return null;
  try {
    const buf = Buffer.from(payload);
    const decipher = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8")) as T;
  } catch { return null; }
}

/** Mascara qualquer segredo antes de log/auditoria: nunca gravamos token, nem parcial. */
export const maskSecret = (v?: string | null) => (v ? `***${v.length}` : null);
