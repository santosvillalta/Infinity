/**
 * Resposta de foto/vídeo com `Range` (resposta 206) — o Safari do iPhone só toca vídeo assim. Sai EM FLUXO, 1 MB por vez: nem o arquivo
 * inteiro nem a faixa inteira ficam na memória (revisão do PR 1, achado 12 — na rota pública, `bytes=0-` repetido viraria ataque). Cabeçalhos de proteção sempre: tipo vindo do banco (nunca da extensão), `nosniff`, `inline`, CSP em
 * sandbox. Quem chama decide o cache (painel: `private, no-store`; loja: público curto, para "tirar do ar" valer logo).
 */
export type RangeSource = { size: number; read: (start: number, end: number) => Promise<Buffer> };
const CHUNK = 1024 * 1024;

/** Uma faixa só (`bytes=a-b`, `a-`, `-n`). Várias faixas ou formato estranho → null (entrega o arquivo inteiro). */
export function parseRange(header: string | null, size: number): { start: number; end: number } | "unsatisfiable" | null {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number; let end: number;
  if (m[1] === "") { const n = Number(m[2]); if (!n) return "unsatisfiable"; start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return "unsatisfiable";
  return { start, end };
}

export async function mediaFileResponse(src: RangeSource, opts: { contentType: string; cacheControl: string; range?: string | null }) {
  const headers: Record<string, string> = {
    "Content-Type": opts.contentType, "Cache-Control": opts.cacheControl, "Accept-Ranges": "bytes", "Content-Disposition": "inline",
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; sandbox",
  };
  const r = parseRange(opts.range ?? null, src.size);
  if (r === "unsatisfiable") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${src.size}` } });
  const { start, end } = r ?? { start: 0, end: src.size - 1 };
  let at = start;
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      if (at > end) { c.close(); return; }
      const to = Math.min(end, at + CHUNK - 1);
      const part = await src.read(at, to);
      if (!part.length) { c.close(); return; }                                // arquivo encolheu: termina sem inventar bytes
      at += part.length; c.enqueue(new Uint8Array(part));
    },
  });
  const length = src.size === 0 ? 0 : end - start + 1;
  return new Response(src.size === 0 ? null : body, { status: r ? 206 : 200,
    headers: { ...headers, "Content-Length": String(length), ...(r ? { "Content-Range": `bytes ${start}-${end}/${src.size}` } : {}) } });
}
