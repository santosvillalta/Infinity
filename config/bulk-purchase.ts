/**
 * AVISO DE COMPRA EM QUANTIDADE — textos e mensagem do WhatsApp numa fonte ÚNICA (pedido do dono, 06/12/2026: "se a pessoa desejar
 * comprar uma quantidade grande de algum produto pode entrar em contato para negociação"). Docs: docs/03-funcionalidades/COMPRA_EM_QUANTIDADE.md.
 *
 * REGRA (Merchant Center em análise de "Deturpação"): o aviso só convida a NEGOCIAR. Nunca promete desconto, percentual, preço ou prazo,
 * nunca cita frete grátis e nunca inventa quantidade mínima — um teste trava isso (`bulk-buy-notice.test.ts`). O número do WhatsApp é o
 * da loja (`storeContact().whatsappUrl`, configuração do painel): este arquivo só monta o texto da mensagem.
 */
export const BULK_PURCHASE = {
  /** título do aviso (cartão do produto e do carrinho, faixa do rodapé) */
  title: "Vai comprar em quantidade?",
  /** frase de apoio */
  text: "Fale com a gente no WhatsApp e negocie.",
  /** botão com WhatsApp */
  button: "Negociar no WhatsApp",
  /** sem WhatsApp configurado: o caminho é o orçamento, que já existe */
  quoteText: "Peça um orçamento e negocie.",
  quoteButton: "Pedir orçamento",
  /** balão do botão flutuante (cabe em duas linhas curtas) */
  noteText: "Fale com a gente e negocie.",
  /** "ou peça um orçamento" ao lado do botão (só no produto, onde o link antigo já existia) */
  orElseQuote: "ou peça um orçamento",
} as const;

/** nome de produto muito longo não vira mensagem enorme */
const NAME_MAX = 120;

/** Mensagem pronta. Com o nome do produto (página do produto) ela já diz qual é; sem ele, vale para qualquer lugar do site. */
export function bulkMessage(productName?: string | null) {
  const name = (productName ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
  return name ? `Olá! Quero comprar em quantidade o produto ${name}.` : "Olá! Quero comprar em quantidade e negociar.";
}

/** Link do WhatsApp da loja com a mensagem pronta (`url` vem de `storeContact().whatsappUrl`). */
export const bulkWhatsappHref = (url: string, productName?: string | null) => `${url}?text=${encodeURIComponent(bulkMessage(productName))}`;
