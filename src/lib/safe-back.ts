import { customerAccount } from "@config/customer-account";

/**
 * Destino pós-login: só caminhos INTERNOS conhecidos (evita open redirect). Pura (sem cookies): serve a ações e serviços.
 * Única consulta aceita: a dúvida sobre produto (`/minha-conta/suporte/novo?produto=<slug>`, slug no formato do cadastro) —
 * docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §2.1. A página de um produto (`/p/<slug>`, sem consulta) também: quem
 * entrou para fazer uma pergunta pública volta para ela (PR 2).
 */
export function safeBack(raw: unknown): string {
  const v = typeof raw === "string" ? raw : "";
  const ok = (/^\/(minha-conta(\/[\w/-]*)?|checkout|meus-pedidos|pedido\/[0-9a-f-]{36})$/i.test(v) || /^\/minha-conta\/suporte\/novo\?produto=[a-z0-9-]{2,120}$/.test(v)
    || /^\/p\/[a-z0-9-]{2,120}$/.test(v)) && !v.startsWith("//");
  return ok ? v : customerAccount.paths.home;
}
