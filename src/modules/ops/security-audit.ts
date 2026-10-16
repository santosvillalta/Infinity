/**
 * RESUMO DA AUDITORIA DE SEGURANÇA (B3 — docs/07-lancamento/PLANO_DE_EMERGENCIA.md §3.5): o que aconteceu de sensível num período,
 * para quem tem o servidor rodar (`pnpm ops:security-audit`) e mostrar ao dono — hoje não há tela de auditoria no painel (R-127).
 * Só LEITURA. Nunca mostra segredo, código, token ou hash: só a ação, quando, quem agiu (nome e e-mail da equipe), o IP confiável
 * (ou nada) e, nas tentativas erradas de login, o e-mail digitado (para enxergar ataque de senha).
 */
import { db } from "@/lib/db";
import { STORE_TIMEZONE } from "@/lib/dates";

/** Ações de segurança por grupo. `prefix` = toda ação que começa assim (ex.: os vários desfechos de estorno). */
const GROUPS: { title: string; actions: string[]; prefixes?: string[] }[] = [
  { title: "Entradas no painel", actions: ["auth.login.success", "auth.login.failed", "auth.login.rate_limited", "auth.login.new_device", "auth.login.second_factor_ok", "auth.login.second_factor_failed",
    "auth.mfa.locked", "auth.mfa.recovery_used"] },
  { title: "Contas, 2FA e sessões", actions: ["user.created", "user.roles.changed", "user.password.reset", "user.password.changed", "user.deactivated", "user.activated",
    "auth.mfa.enabled", "auth.mfa.changed", "auth.mfa.reset", "auth.mfa.reset_breakglass", "auth.mfa.recovery_regenerated", "auth.sessions.revoked_all"] },
  { title: "Dinheiro", actions: ["payment.refunded"], prefixes: ["refund."] },
  { title: "Loja e integrações", actions: ["setting.updated", "integration.connected", "integration.disconnected", "promotion.published", "promotion.updated_live",
    "promotion.resumed", "customer.access_codes_unlocked"] },
];
const EXACT = GROUPS.flatMap((g) => g.actions);
const PREFIXES = GROUPS.flatMap((g) => g.prefixes ?? []);
const isSecurity = (a: string) => EXACT.includes(a) || PREFIXES.some((p) => a.startsWith(p));
const groupOf = (a: string) => GROUPS.find((g) => g.actions.includes(a) || (g.prefixes ?? []).some((p) => a.startsWith(p)))!;

export type SecurityAuditSummary = {
  since: Date; until: Date;
  groups: { title: string; items: { action: string; count: number }[] }[];
  recent: { at: Date; action: string; actor: string; ip: string | null; detail: string | null }[];
};

export async function securityAuditSummary(p: { since: Date; until?: Date; limit?: number }): Promise<SecurityAuditSummary> {
  const until = p.until ?? new Date();
  const where = { createdAt: { gte: p.since, lte: until }, OR: [{ action: { in: EXACT } }, ...PREFIXES.map((x) => ({ action: { startsWith: x } }))] };
  const counts = await db.auditLog.groupBy({ by: ["action"], where, _count: { _all: true } });
  const groups = GROUPS.map((g) => ({ title: g.title, items: counts.filter((c) => isSecurity(c.action) && groupOf(c.action) === g)
    .map((c) => ({ action: c.action, count: c._count._all })).sort((a, b) => b.count - a.count || a.action.localeCompare(b.action)) }));
  const rows = await db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: p.limit ?? 30,
    select: { createdAt: true, action: true, actorId: true, ip: true, after: true } });
  const ids = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))];
  const users = new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } })).map((u) => [u.id, `${u.name} <${u.email}>`]));
  const recent = rows.map((r) => {
    const after = (r.after ?? {}) as Record<string, unknown>;
    // só o que ajuda a enxergar o ataque, nunca o conteúdo inteiro do registro
    const detail = r.action.startsWith("auth.login.failed") || r.action === "auth.login.rate_limited" ? (typeof after.email === "string" ? `e-mail digitado: ${after.email}` : null)
      : r.action === "auth.login.new_device" && typeof after.device === "string" ? `${after.device} (${String(after.method ?? "")})`
      : r.action === "setting.updated" && typeof after.key === "string" ? `campo: ${after.key}`
      : r.action === "auth.sessions.revoked_all" ? `sessões encerradas: ${String(after.count ?? "?")}`
      : null;
    return { at: r.createdAt, action: r.action, actor: r.actorId ? users.get(r.actorId) ?? r.actorId : "sistema", ip: r.ip, detail };
  });
  return { since: p.since, until, groups, recent };
}

const when = (d: Date) => d.toLocaleString("pt-BR", { timeZone: STORE_TIMEZONE, dateStyle: "short", timeStyle: "short" });

/** Texto para o terminal. */
export function formatSecurityAudit(s: SecurityAuditSummary): string {
  const out = [`Auditoria de segurança — de ${when(s.since)} a ${when(s.until)} (horário de Brasília)`, ""];
  for (const g of s.groups) {
    out.push(`${g.title}:`);
    if (g.items.length === 0) out.push("  nenhuma ocorrência");
    for (const i of g.items) out.push(`  ${i.action.padEnd(36)} ${i.count}`);
    out.push("");
  }
  out.push(`Últimas ocorrências (${s.recent.length}):`);
  if (s.recent.length === 0) out.push("  nenhuma");
  for (const r of s.recent) out.push(`  ${when(r.at)}  ${r.action}  ${r.actor}${r.ip ? `  IP ${r.ip}` : ""}${r.detail ? `  — ${r.detail}` : ""}`);
  return out.join("\n");
}
