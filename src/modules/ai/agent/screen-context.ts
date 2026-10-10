/**
 * CONTEXTO DA TELA — Infinity AI, AI-03. O painel pode dizer ao chat QUAL item o usuário está vendo (produto, pedido ou
 * orçamento). Regras:
 *  - o navegador manda só `{tipo, id}` — NÃO confiável. O SERVIDOR relê o item, confere a permissão do dado e monta o
 *    rótulo; sem permissão, inexistente ou excluído ⇒ o contexto é descartado (nada vaza, nem a existência do item);
 *  - ao modelo vai só `{tipo, rótulo}` (sem id). O modelo só pode dizer "use o contexto" (`usar_contexto`); quem
 *    substitui pelo alvo real é o servidor;
 *  - o alvo usado é SEMPRE mostrado na resposta ("Sobre: …") e na proposta (aviso + alvo), para o usuário conferir;
 *  - um SKU/número escrito na pergunta vale mais que o contexto da tela.
 * Só leitura.
 */
import { z } from "zod";
import type { Permission } from "@config/roles";
import { db } from "@/lib/db";
import { hasPermission, type SessionUser } from "@/modules/auth/rbac";
import { safeData } from "./read-tools";

export const SCREEN_TYPES = ["produto", "pedido", "orcamento"] as const;
export type ScreenType = (typeof SCREEN_TYPES)[number];
export const screenContextInput = z.object({ tipo: z.enum(SCREEN_TYPES), id: z.string().uuid() }).strict();
export type ScreenContextInput = z.infer<typeof screenContextInput>;
/** Item resolvido pelo servidor (o id nunca vai ao modelo). */
export type ScreenContext =
  | { tipo: "produto"; id: string; sku: string; label: string; href: string }
  | { tipo: "pedido"; id: string; number: string; label: string; href: string }
  | { tipo: "orcamento"; id: string; number: string; label: string; href: string };
/** O que a tela e o histórico guardam/mostram (sem dado pessoal). */
export type PublicScreenContext = { tipo: ScreenType; label: string; href: string };

/** Permissão do DADO exigida para usar cada tipo de contexto (a mesma das leituras correspondentes). */
export const SCREEN_PERMISSION: Record<ScreenType, Permission> = { produto: "products.read", pedido: "orders.read", orcamento: "quotes.write" };
const TYPE_LABEL: Record<ScreenType, string> = { produto: "produto", pedido: "pedido", orcamento: "orçamento" };

/** "produto:<uuid>" (parâmetro `ctx` da URL) → entrada validada; qualquer outra coisa ⇒ null. */
export function parseContextParam(raw: unknown): ScreenContextInput | null {
  if (typeof raw !== "string" || raw.length > 60) return null;
  const m = /^(produto|pedido|orcamento):([0-9a-f-]{36})$/i.exec(raw.trim());
  if (!m) return null;
  const p = screenContextInput.safeParse({ tipo: m[1].toLowerCase(), id: m[2].toLowerCase() });
  return p.success ? p.data : null;
}

/** Relê o item no banco com a permissão ATUAL do usuário. null ⇒ inutilizável (sem acesso, inexistente, excluído). */
export async function resolveScreenContext(user: SessionUser, raw: unknown): Promise<ScreenContext | null> {
  const p = screenContextInput.safeParse(raw);
  if (!p.success || !hasPermission(user, SCREEN_PERMISSION[p.data.tipo])) return null;
  const { tipo, id } = p.data;
  if (tipo === "produto") {
    const x = await db.product.findFirst({ where: { id, deletedAt: null }, select: { id: true, sku: true, name: true } });
    return x ? { tipo, id: x.id, sku: x.sku, label: `${safeData(x.name)} (SKU ${safeData(x.sku, 40)})`, href: `/admin/produtos/${x.id}` } : null;
  }
  if (tipo === "pedido") {
    const x = await db.order.findUnique({ where: { id }, select: { id: true, number: true } });
    return x ? { tipo, id: x.id, number: String(x.number), label: `Pedido #${x.number}`, href: `/admin/pedidos/${x.id}` } : null;
  }
  const x = await db.quote.findUnique({ where: { id }, select: { id: true, number: true, kind: true } });
  return x ? { tipo, id: x.id, number: String(x.number), label: `Orçamento #${x.number} (${x.kind === "maintenance" ? "manutenção" : "produtos"})`, href: `/admin/orcamentos/${x.id}` } : null;
}

export const publicContext = (c: ScreenContext | null): PublicScreenContext | null => (c ? { tipo: c.tipo, label: c.label, href: c.href } : null);
/** O que o PLANO recebe: tipo e rótulo, nunca o id. */
export const contextForPlan = (c: ScreenContext | null) => (c ? { tipo: TYPE_LABEL[c.tipo], rotulo: c.label } : null);

/**
 * Link "Analisar com o Infinity AI" de uma tela do painel. null quando o usuário não usa a IA, não pode ver o dado ou a
 * IA está desligada (`enabled` = `chatEnabled()`, calculado pela página) — o botão simplesmente não aparece.
 */
export function aiEntryHref(user: SessionUser, tipo: ScreenType, id: string, enabled: boolean): string | null {
  if (!enabled || !hasPermission(user, "ai.query") || !hasPermission(user, SCREEN_PERMISSION[tipo])) return null;
  return `/admin/ia?ctx=${tipo}:${id}`;
}

/**
 * A pergunta SE REFERE ao item da tela? ("este produto", "esse pedido", "analisa esse", "aqui", "deste"…). Usado para
 * não aceitar `usar_contexto` do modelo quando o usuário não apontou para o item.
 */
const DEICTIC = /\b(d?es[st][ea]s?|d?est[ea]s? aqui|aqui|nel[ea]|del[ea]|isso|isto|desse|deste|nesse|neste)\b/;
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
export const refersToScreen = (texts: string[]) => texts.some((t) => DEICTIC.test(fold(t)));
