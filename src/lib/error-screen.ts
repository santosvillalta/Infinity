/**
 * R-234 parte A (docs/03-funcionalidades/PAGINA_DE_ERRO.md): regras e textos PUROS das telas de erro. Sem banco, sem serviços,
 * sem ambiente — uma tela de erro nunca pode depender do que pode estar quebrado. Só importa a lista do menu do painel (config).
 */
import { adminNav } from "@config/admin-menu";

/** Endereço do painel? (`/admin` ou `/admin/…`; `/administrador` não conta.) */
export function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

/** Páginas de compra, pagamento e acompanhamento do pedido (inclui a conta do cliente): o texto de erro aqui é outro ("não pague de novo") e não fala de carrinho. */
export function isPurchasePath(pathname: string): boolean {
  return ["/checkout", "/pedido", "/minha-conta/pedidos"].some((base) => pathname === base || pathname.startsWith(`${base}/`));
}

/** Seção do painel onde a pessoa estava (a rota mais específica do menu que casa com o endereço) — ou null (visão geral/desconhecida). */
export function adminSectionFor(pathname: string): { label: string; href: string } | null {
  let best: { label: string; href: string } | null = null;
  for (const g of adminNav) for (const it of g.items) {
    if (it.href === "/admin") continue;
    if ((pathname === it.href || pathname.startsWith(`${it.href}/`)) && (!best || it.href.length > best.href.length)) best = { label: it.label, href: it.href };
  }
  return best;
}

export const ERROR_TEXT = {
  store: {
    eyebrow: "Algo deu errado",
    title: "Não conseguimos abrir esta página agora.",
    default: { body: "O problema é nosso, não seu. Tente de novo em alguns instantes. Se estava montando um pedido, o seu carrinho continua guardado neste aparelho." },
    // pagamento: nunca sugerir pagar de novo; só orientar a conferir o pedido ou falar com a gente
    purchase: { body: "O problema é nosso, não seu. Se você acabou de pagar, não pague de novo: veja seus pedidos ou fale com a gente." },
    retry: "Tentar de novo",
    home: "Voltar para o início",
  },
  admin: {
    eyebrow: "Não foi possível concluir",
    title: "Não conseguimos carregar esta tela agora.",
    body: "Pode ser a internet ou um problema nosso. Tente de novo em instantes. Se você estava escrevendo um texto longo (produto, políticas, parceiros ou guias), ele fica guardado neste computador por 12 horas e volta a ser oferecido quando a tela abrir.",
    offline: "Parece que a internet caiu. Confira a conexão e tente de novo. Se você estava escrevendo um texto longo (produto, políticas, parceiros ou guias), ele fica guardado neste computador por 12 horas.",
    retry: "Tentar de novo",
    overview: "Voltar para a visão geral",
    code: "Código para o suporte",
  },
  global: {
    brand: "Infinity LED",
    title: "Estamos com um problema.",
    body: "A loja não conseguiu carregar agora. Tente de novo em instantes. Se você acabou de pagar, não pague de novo.",
    retry: "Tentar de novo",
    home: "Ir para o início",
  },
} as const;
