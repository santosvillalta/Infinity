/**
 * Arquivo de um trabalho no armazenamento PRIVADO, para as rotas do painel e da loja (cada uma confere antes quem pode ler).
 * Leitura em pedaços (Range) — o vídeo nunca entra inteiro na memória a cada pedaço do Safari.
 */
import { createHash } from "node:crypto";
import type { RangeSource } from "@/lib/media-range";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";

/** Sem `size/readRange` no adapter (os armazenamentos falsos dos testes), lê inteiro e recorta. */
export async function mediaSource(key: string): Promise<RangeSource | null> {
  const s = getPrivateFileStorage();
  if (s.size && s.readRange) {
    const size = await s.size(key);
    return size === null ? null : { size, read: (a, b) => s.readRange!(key, a, b) };
  }
  const all = await s.get(key);
  return all ? { size: all.length, read: async (a, b) => all.subarray(a, b + 1) } : null;
}

/**
 * "Versão" da capa para o endereço (`?v=capa&c=<rev>`): muda quando o dono troca a capa, então o navegador e o Cloudflare (cache de
 * 1 hora) buscam a nova na hora. Resumo da chave — a chave em si nunca vai à tela.
 */
export const posterRev = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, 10);

/** A capa é sempre foto validada; o tipo sai da extensão que o PRÓPRIO servidor escolheu ao gravar (nunca do nome enviado). */
export const posterType = (key: string) => (key.endsWith(".png") ? "image/png" : key.endsWith(".webp") ? "image/webp" : "image/jpeg");
