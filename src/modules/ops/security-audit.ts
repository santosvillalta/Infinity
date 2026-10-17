/**
 * RESUMO DA AUDITORIA DE SEGURANÇA (B3 — docs/07-lancamento/PLANO_DE_EMERGENCIA.md §3.5): o que aconteceu de sensível num período,
 * para quem tem o servidor rodar (`pnpm ops:security-audit`) e mostrar ao dono — hoje não há tela de auditoria no painel (R-127).
 * Só LEITURA. Nunca mostra segredo, código, token ou hash: só a ação, quando, quem agiu (nome e e-mail da equipe), o IP confiável
 * (ou nada) e, nas tentativas erradas de login, o e-mail digitado (para enxergar ataque de senha).
 * Revisão do #72: grupo de preços/cupons/frete/orçamentos (M-2), últimas ocorrências POR GRUPO (M-3: uma enxurrada de logins
 * errados não esconde nada), o CAMPO da Empresa que mudou (M-1), quem fez uma ação do sistema (B-8) e texto limpo de caracteres de
 * controle (B-1: um nome de funcionário não reescreve a linha no terminal).
 */
import { db } from "@/lib/db";
import { STORE_TIMEZONE } from "@/lib/dates";

/** Ações de segurança por grupo. `prefix` = toda ação que começa assim (ex.: os vários desfechos de estorno). */
const GROUPS: { title: string; actions: string[]; prefixes?: string[] }[] = [
  { title: "Entradas no painel", actions: ["auth.login.success", "auth.login.new_device", "auth.login.second_factor_required", "auth.login.second_factor_ok",
    "auth.mfa.recovery_used", "auth.stepup.session_revoked"] },
  // 2ª revisão do #72 (M-3): as tentativas ERRADAS num grupo próprio — um robô sem login não empurra o "aparelho novo" para fora
  { title: "Tentativas erradas (login, código e recuperação)", actions: ["auth.login.failed", "auth.login.rate_limited", "auth.login.second_factor_failed", "auth.mfa.locked",
    "auth.stepup.failed", "auth.mfa.recovery_failed"] },
  { title: "Contas, 2FA e sessões", actions: ["user.created", "user.roles.changed", "user.password.reset", "user.password.changed", "user.deactivated", "user.activated",
    "auth.mfa.enroll_started", "auth.mfa.change_started", "auth.mfa.enabled", "auth.mfa.changed", "auth.mfa.reset", "auth.mfa.reset_breakglass", "auth.mfa.recovery_regenerated",
    "auth.sessions.revoked_all"] },
  { title: "Dinheiro", actions: ["payment.refunded", "payment.refunded.without_settlement"], prefixes: ["refund."] },
  // M-2: o que os alertas da loja também olham (fonte única com o #70 fica para quando ele entrar — R-128)
  { title: "Anomalias de pagamento", actions: ["payment.webhook.amount_mismatch", "payment.attach.amount_mismatch", "checkout_session.failed_but_charged", "checkout_charge.orphan",
    "checkout_session.create.unknown", "checkout_session.env_mismatch"], prefixes: ["payment.exception.opened"] },
  { title: "Preços, cupons, frete e orçamentos", actions: ["price.created", "price.updated", "price.tiers.set", "product.offer.added", "product.offer.updated", "product.cost.set",
    "product.bundle.set", "coupon.created", "coupon.updated", "coupon.deactivated", "shipping.table.options", "shipping.table.rule_added", "shipping.table.rule_removed",
    "quote.item.added", "quote.item.updated", "quote.item.removed", "quote.terms.updated", "quote.status.sent", "quote.converted"], prefixes: ["promotion."] },
  { title: "Loja e integrações", actions: ["setting.updated", "integration.connected", "integration.disconnected", "import.applied", "import.rolled_back",
    "customer.access_codes_unlocked"] },
];
const EXACT = GROUPS.flatMap((g) => g.actions);
const PREFIXES = GROUPS.flatMap((g) => g.prefixes ?? []);
const inGroup = (g: (typeof GROUPS)[number], a: string) => g.actions.includes(a) || (g.prefixes ?? []).some((p) => a.startsWith(p));
const groupWhere = (g: (typeof GROUPS)[number]) => [{ action: { in: g.actions } }, ...(g.prefixes ?? []).map((x) => ({ action: { startsWith: x } }))];

/** Texto seguro para o terminal: sem caracteres de controle (C0, DEL, C1 — inclui ESC e CR) e com tamanho limitado. */
/** 2ª revisão do #72 (N-10): também bidirecionais (U+202A–202E, U+2066–2069), largura zero (U+200B–200F, U+FEFF) e U+2028/2029. */
export const termSafe = (s: string, max = 120) => s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029\ufeff]/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);

export type SecurityAuditSummary = {
  since: Date; until: Date;
  groups: { title: string; items: { action: string; count: number }[] }[];
  recent: { at: Date; action: string; actor: string; ip: string | null; detail: string | null }[];
};

/** `limit` = últimas ocorrências POR GRUPO (padrão 10). */
export async function securityAuditSummary(p: { since: Date; until?: Date; limit?: number }): Promise<SecurityAuditSummary> {
  const until = p.until ?? new Date();
  const period = { createdAt: { gte: p.since, lte: until } };
  const where = { ...period, OR: [{ action: { in: EXACT } }, ...PREFIXES.map((x) => ({ action: { startsWith: x } }))] };
  const counts = await db.auditLog.groupBy({ by: ["action"], where, _count: { _all: true } });
  const groups = GROUPS.map((g) => ({ title: g.title, items: counts.filter((c) => inGroup(g, c.action))
    .map((c) => ({ action: c.action, count: c._count._all })).sort((a, b) => b.count - a.count || a.action.localeCompare(b.action)) }));
  const per = Math.max(1, Math.min(200, p.limit ?? 10));   // o comando já recusa acima de 200 (N-4)
  const rows = (await Promise.all(GROUPS.map((g) => db.auditLog.findMany({ where: { ...period, OR: groupWhere(g) }, orderBy: { createdAt: "desc" }, take: per,
    select: { id: true, createdAt: true, action: true, actorId: true, ip: true, after: true, entityId: true } }))))
    .flat().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
  const ids = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))];
  const users = new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } })).map((u) => [u.id, `${termSafe(u.name, 60)} <${u.email}>`]));
  const recent = rows.map((r) => {
    const after = (r.after ?? {}) as Record<string, unknown>;
    // só o que ajuda a enxergar o ataque, nunca o conteúdo inteiro do registro
    const detail = r.action.startsWith("auth.login.failed") || r.action === "auth.login.rate_limited" ? (typeof after.email === "string" ? `e-mail digitado: ${termSafe(after.email, 80)}` : null)
      : r.action === "auth.login.new_device" && typeof after.device === "string" ? `${termSafe(after.device, 60)} (${termSafe(String(after.method ?? ""), 20)})`
      : r.action === "setting.updated" && r.entityId ? `campo: ${termSafe(r.entityId, 60)}`
      : r.action === "auth.sessions.revoked_all" ? `sessões encerradas: ${termSafe(String(after.count ?? "?"), 12)}`
      : null;
    const by = typeof after.by === "string" ? termSafe(after.by, 80) : null;
    const actor = r.actorId ? users.get(r.actorId) ?? r.actorId : by ? `sistema (por: ${by})` : "sistema";
    return { at: r.createdAt, action: r.action, actor, ip: r.ip ? termSafe(r.ip, 45) : null, detail };
  });
  return { since: p.since, until, groups, recent };
}

/**
 * Período do comando (`pnpm ops:security-audit`): `--horas N` (padrão 24) OU `--desde AAAA-MM-DD [--ate AAAA-MM-DD]`, e
 * `--limite N` (últimas por grupo). Revisão do #72 (B-7): data inexistente, fim antes do início e opções que se anulam são recusados.
 */
export function parseAuditPeriod(argv: readonly string[], now = new Date()): { since: Date; until?: Date; limit?: number } | { error: string } {
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const day = (v: string, end: boolean): Date | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const probe = new Date(Date.UTC(y, mo - 1, d));
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;   // 2026-02-30, 2026-13-45
    return new Date(`${v}T${end ? "23:59:59" : "00:00:00"}-03:00`);
  };
  // N-4: opção desconhecida (ex.: "--dese") é recusada — nada de cair em silêncio nas últimas 24 h
  const known = new Set(["--horas", "--desde", "--ate", "--limite"]);
  for (let i = 0; i < argv.length; i += 2) if (!known.has(argv[i]) || argv[i + 1] === undefined || argv[i + 1].startsWith("--")) return { error: `Opção desconhecida ou sem valor: ${argv[i]} (use --horas, --desde, --ate, --limite).` };
  const horas = arg("--horas"); const desde = arg("--desde"); const ate = arg("--ate"); const limite = arg("--limite");
  if (horas !== undefined && (desde !== undefined || ate !== undefined)) return { error: "Use --horas OU --desde/--ate, não os dois." };
  if (horas !== undefined && !/^\d{1,4}$/.test(horas)) return { error: "--horas precisa ser um número (ex.: 72)." };
  if (limite !== undefined && !/^(?:[1-9]\d?|1\d\d|200)$/.test(limite)) return { error: "--limite precisa ser um número de 1 a 200 (ex.: 20)." };
  if (ate !== undefined && desde === undefined) return { error: "--ate precisa de --desde." };
  const since = desde !== undefined ? day(desde, false) : new Date(now.getTime() - Number(horas ?? 24) * 3_600_000);
  if (!since) return { error: `Data inválida: ${desde} (use AAAA-MM-DD, uma data que existe).` };
  const until = ate !== undefined ? day(ate, true) : undefined;
  if (until === null) return { error: `Data inválida: ${ate} (use AAAA-MM-DD, uma data que existe).` };
  if (until && until < since) return { error: "--ate é antes de --desde." };
  return { since, ...(until ? { until } : {}), ...(limite ? { limit: Number(limite) } : {}) };
}

const when = (d: Date) => d.toLocaleString("pt-BR", { timeZone: STORE_TIMEZONE, dateStyle: "short", timeStyle: "short" });

/** Texto para o terminal. */
export function formatSecurityAudit(s: SecurityAuditSummary): string {
  const out = [`Auditoria de segurança — de ${when(s.since)} a ${when(s.until)} (horário de Brasília)`, ""];
  for (const g of s.groups) {
    out.push(`${g.title}:`);
    if (g.items.length === 0) out.push("  nenhuma ocorrência");
    for (const i of g.items) out.push(`  ${termSafe(i.action, 60).padEnd(36)} ${i.count}`);
    out.push("");
  }
  out.push(`Últimas ocorrências (${s.recent.length}, as mais recentes de cada grupo):`);
  if (s.recent.length === 0) out.push("  nenhuma");
  for (const r of s.recent) out.push(`  ${when(r.at)}  ${termSafe(r.action, 60)}  ${termSafe(r.actor, 120)}${r.ip ? `  IP ${termSafe(r.ip, 45)}` : ""}${r.detail ? `  — ${termSafe(r.detail, 160)}` : ""}`);
  return out.join("\n");
}
