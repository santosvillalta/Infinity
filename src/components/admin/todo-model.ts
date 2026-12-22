/** "Para fazer agora" (Visão geral): o que a faixa mostra, a partir das MESMAS contagens do menu (`getNavBadges`). */
export type NavBadge = { count: number; severity: "ok" | "atencao" | "acao"; hint: string };

/** Ordem = dinheiro primeiro, depois cliente esperando, depois operação. */
export const TODO_QUEUES = [
  { href: "/admin/pedidos", title: "Pagamentos a conferir", cta: "Conferir" },
  { href: "/admin/atendimento", title: "Conversas aguardando", cta: "Responder" },
  { href: "/admin/pos-venda", title: "Cancelamentos e devoluções", cta: "Resolver" },
  { href: "/admin/operacao", title: "Para despachar", cta: "Abrir Despachar hoje" },
  { href: "/admin/orcamentos", title: "Orçamentos novos", cta: "Responder" },
] as const;

export type TodoItem = (typeof TODO_QUEUES)[number] & NavBadge;
export type TodoView = { kind: "erro" } | { kind: "em-dia" } | { kind: "itens"; items: TodoItem[] };

/** `null` = a leitura falhou. Falha NUNCA vira "em dia" (regra do dono: resultado desconhecido não vira "nada pendente" —
 *  a fila de pedidos inclui cobrança e estorno sem confirmação). O menu, na mesma falha, só deixa de mostrar os números. */
export function todoView(badges: Record<string, NavBadge> | null): TodoView {
  if (!badges) return { kind: "erro" };
  const items = TODO_QUEUES.flatMap((q) => (badges[q.href]?.count ? [{ ...q, ...badges[q.href] }] : []));
  return items.length ? { kind: "itens", items } : { kind: "em-dia" };
}

/** Linhas de "Outros pontos de atenção" sem o que a faixa JÁ mostra: some só a linha com o mesmo destino e a mesma
 *  contagem de um item exibido. Faixa com erro ou sem aquela fila → a linha fica (nada escondido por suposição). */
export function withoutStripDuplicates<T extends { href: string; count: number }>(view: TodoView, rows: T[]): T[] {
  if (view.kind !== "itens") return rows;
  return rows.filter((r) => !view.items.some((i) => i.href === r.href && i.count === r.count));
}
