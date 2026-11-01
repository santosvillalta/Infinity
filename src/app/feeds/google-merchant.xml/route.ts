import { getMerchantFeedXml } from "@/modules/seo/merchant-feed";

/** Lido na hora (preço e disponibilidade mudam): o cache de 60 s fica dentro do serviço, não no navegador nem na CDN. */
export const dynamic = "force-dynamic";

/**
 * Feed do Google Merchant Center (docs/03-funcionalidades/GOOGLE_MERCHANT_FEED.md). Público (é o que a loja já mostra), só leitura.
 * Erro de leitura = 503 em texto: NUNCA um arquivo vazio ou parcial, porque o Merchant Center mantém o último arquivo bom quando a busca falha,
 * mas despublicaria os produtos se recebesse uma lista vazia.
 */
export async function GET() {
  try {
    return new Response(await getMerchantFeedXml(), {
      headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" },
    });
  } catch (e) {
    console.error("[merchant-feed] falha ao montar o arquivo", e instanceof Error ? e.message : e);
    return new Response("Feed indisponível no momento.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
}
