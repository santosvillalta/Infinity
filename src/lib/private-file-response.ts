/**
 * Resposta de arquivo PRIVADO (Etapa 25): mesmos cabeçalhos das rotas de documento/anexo (24A.4/24B.2) — sem cache
 * compartilhado, sem sniffing, em sandbox, sem chave interna nem caminho no cabeçalho.
 */
export const privateNotFound = () => new Response("Não encontrado.", { status: 404, headers: { "Cache-Control": "private, no-store" } });

export function privateFile(body: Buffer, contentType: string, disposition: { inline: true } | { filename: string }) {
  return new Response(new Uint8Array(body), { headers: {
    "Content-Type": contentType,
    "Content-Disposition": "inline" in disposition ? "inline" : `attachment; filename="${disposition.filename.replace(/[^\w.-]/g, "_")}"`,
    "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": contentType.startsWith("image/") ? "default-src 'none'; img-src 'self'; sandbox" : "default-src 'none'; sandbox",
  } });
}
