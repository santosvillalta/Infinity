/**
 * RESUMO DA AUDITORIA DE SEGURANÇA (B3 — docs/07-lancamento/PLANO_DE_EMERGENCIA.md §3.5): o que aconteceu de sensível num período,
 * para quem tem o servidor rodar (`pnpm ops:security-audit`) e mostrar ao dono — hoje não há tela de auditoria no painel (R-127).
 * Só LEITURA. Nunca mostra segredo, código, token ou hash: só a ação, quando, quem agiu (nome e e-mail da equipe), o IP confiável
 * (ou nada), nas tentativas erradas de login o e-mail digitado (para enxergar ataque de senha) e, nas ações de conta, a CONTA-ALVO.
 * Revisão do #72: grupo de preços/cupons/frete/orçamentos (M-2), o CAMPO da Empresa que mudou (M-1), quem fez uma ação do sistema
 * (B-8) e texto limpo de caracteres de controle (B-1: um nome de funcionário não reescreve a linha no terminal).
 * 3ª revisão: as últimas ocorrências vêm POR AÇÃO (M-4: logins certos em laço ou a tela de ativação não enterram um "aparelho novo",
 * um bloqueio ou uma conta criada), `--acao` (só uma ação), a conta-alvo e os papéis (M-1) e mais ações nos grupos (B-6).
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
    "auth.sessions.revoked_all", "auth.owner_restored"] },
  { title: "Dinheiro", actions: ["payment.refunded", "payment.refunded.without_settlement"], prefixes: ["refund."] },
  // M-2: o que os alertas da loja também olham (fonte única com o #70 fica para quando ele entrar — R-128). 3ª revisão (B-6): todas as
  // ações de exceção de pagamento (aberta, resolvida, ciente), não só a abertura
  { title: "Anomalias de pagamento", actions: ["payment.webhook.amount_mismatch", "payment.attach.amount_mismatch", "checkout_session.failed_but_charged", "checkout_charge.orphan",
    "checkout_session.create.unknown", "checkout_session.env_mismatch"], prefixes: ["payment.exception."] },
  { title: "Preços, cupons, frete e orçamentos", actions: ["price.created", "price.updated", "price.tiers.set", "product.offer.added", "product.offer.updated", "product.cost.set",
    "product.bundle.set", "coupon.created", "coupon.updated", "coupon.deactivated", "shipping.table.options", "shipping.table.rule_added", "shipping.table.rule_removed",
    "quote.item.added", "quote.item.updated", "quote.item.removed", "quote.terms.updated", "quote.status.sent", "quote.converted"], prefixes: ["promotion."] },
  // 3ª revisão (B-6): o que um invasor usaria para mexer na loja ou falar com cliente em nome dela
  { title: "Catálogo, pedidos e conversas com clientes", actions: ["product.updated", "product.status.changed", "order.status.cancelled", "return.label.created",
    "support.case.started_by_staff", "support.staff_message", "support.staff_conversation.limit_reached"],
    // LGPD, PR-L1: exportar os dados de um titular é ação que o dono precisa enxergar (quem exportou, se achou, quanto)
    prefixes: ["privacy."] },
  // revisão do #88 (S-3): declarar ou revogar a nota fiscal à mão libera ou trava o lançamento — com como foi confirmado
  { title: "Loja e integrações", actions: ["setting.updated", "integration.connected", "integration.disconnected", "import.applied", "import.rolled_back",
    "customer.access_codes_unlocked", "alert.fiscal_notice"], prefixes: ["fiscal."] },
];
const EXACT = GROUPS.flatMap((g) => g.actions);
const PREFIXES = GROUPS.flatMap((g) => g.prefixes ?? []);
const inGroup = (g: (typeof GROUPS)[number], a: string) => g.actions.includes(a) || (g.prefixes ?? []).some((p) => a.startsWith(p));
/** Ações cujo ALVO é uma conta do painel (`entityId` = usuário): o resumo mostra qual conta (M-1). */
const ACCOUNT_TARGET = new Set(["user.created", "user.roles.changed", "user.password.reset", "user.password.changed", "user.deactivated", "user.activated",
  "auth.mfa.enabled", "auth.mfa.changed", "auth.mfa.reset", "auth.mfa.reset_breakglass", "auth.mfa.recovery_used", "auth.mfa.recovery_regenerated", "auth.owner_restored",
  "auth.login.second_factor_failed", "auth.mfa.locked", "auth.mfa.recovery_failed", "auth.login.new_device"]);

/**
 * Texto seguro para o terminal, com tamanho limitado. 3ª revisão do #72 (B-5): sai TODA a categoria Unicode de controle e formato
 * (`Cc`: C0, DEL, C1 — inclui ESC e CR; `Cf`: bidirecionais, largura zero, U+061C, U+2060–2064, U+00AD, U+180E, U+FEFF, tags…) e
 * os separadores de linha e parágrafo (U+2028/2029).
 */
export const termSafe = (s: string, max = 120) => s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);

export type SecurityAuditSummary = {
  since: Date; until: Date; action?: string;
  groups: { title: string; items: { action: string; count: number }[] }[];
  recent: { at: Date; action: string; actor: string; ip: string | null; detail: string | null }[];
};

// papéis e e-mails (desativados no restore): 4ª revisão do #72 (B4-5) — limite de 80, o mesmo dos e-mails no resto do resumo
/** Detalhe de uma linha do resumo: cabe a lista de contas desativadas no restore (4ª revisão do #72, B4-5); a lista inteira: ops:admin-list-users */
const DETAIL_MAX = 600;
const roleList = (v: unknown) => (Array.isArray(v) ? v.map((x) => termSafe(String(x), 80)).join(", ") : null);
/** Aviso ao dono da declaração/revogação fiscal (S-3 do #88): se o e-mail saiu ou por que não, e por qual remetente — nunca o endereço. */
const fiscalNoticeDetail = (after: Record<string, unknown>, currentRefs: Map<string, string | null>) => {
  // a máscara não distingue contas com a mesma inicial no mesmo provedor: a IMPRESSÃO (HMAC) gravada diz se o destino de então é o configurado agora
  const confere = (x: Record<string, unknown>) => typeof x.ref !== "string" || !currentRefs.size ? "" : currentRefs.get(String(x.chave)) === x.ref ? " — confere com o destino atual" : " — NÃO CONFERE com o destino configurado agora";
  const destinos = Array.isArray(after.destinos) ? after.destinos.map((d) => { const x = (d && typeof d === "object" ? d : {}) as Record<string, unknown>;
    return `${termSafe(String(x.chave ?? "?"), 30)} ${termSafe(String(x.para ?? "?"), 40)} → ${termSafe(String(x.resultado ?? "?"), 12)}${x.mensagem ? ` (msg ${termSafe(String(x.mensagem), 40)})` : ""}${confere(x)}`; }) : [];
  return `aviso ao dono: ${after.about === "revoked" ? "revogada" : after.about === "declared" ? "declarada" : "?"} → ${termSafe(String(after.result ?? "?"), 20)} (remetente: ${termSafe(String(after.sender ?? "?"), 20)}${destinos.length ? `; para: ${destinos.join("; ")}` : ""})`;
};
/** Cada declaração/revogação com o aviso que a acompanha; SEM aviso registrado = comando interrompido ou registro feito sem o comando. */
const fiscalNoticeOf = (result: unknown, after: Record<string, unknown>) => ` · aviso ao dono: ${result !== undefined ? termSafe(String(result), 20)
  : after.via === "ensaio" ? "não se aplica (ensaio: não avisa por desenho)" : after.via === undefined ? "não se aplica (registro anterior ao aviso por e-mail)"
  : after.via !== "terminal" ? "via desconhecida (confira)" : "NÃO REGISTRADO (comando interrompido ou registro feito sem o comando)"}`;
/** Ambiente do registro que não é de produção: um aviso "enviado" de lá pode não ter chegado ao dono. */
const notProduction = (o: Record<string, unknown>) => (o.nodeEnv !== undefined || o.appEnv !== undefined) && (o.nodeEnv !== "production" || ["test", "e2e", "development", "staging-demo"].includes(String(o.appEnv ?? "")))
  ? " · ATENÇÃO: não é ambiente de produção" : "";
/** Exportação dos dados de um titular (LGPD, PR-L1): se achou e quanto — nunca o e-mail (a auditoria guarda só um resumo dele). */
const privacyDetail = (after: Record<string, unknown>) => {
  const c = (after.contagens && typeof after.contagens === "object" ? after.contagens : {}) as Record<string, unknown>;
  const n = (v: unknown) => termSafe(String(v ?? 0), 6);
  return after.encontrado === true ? `exportação gerada · pedidos/orçamentos/conversas: ${n(c.pedidos)}/${n(c.orcamentos)}/${n(c.conversas)}` : "e-mail sem cadastro (nada gerado)";
};
/** Anonimização (LGPD, PR-L2): a referência do pedido no registro e o que mudou, ou os motivos da recusa — nunca o e-mail. */
const anonymizeDetail = (after: Record<string, unknown>) => {
  const c = (after.contagens && typeof after.contagens === "object" ? after.contagens : {}) as Record<string, unknown>;
  const pedido = `pedido: ${termSafe(String(after.pedido ?? "?"), 80)}`;
  if (Array.isArray(after.motivos)) return `${pedido} · recusada: ${termSafe(after.motivos.map(String).join("; "), 300)}`;
  return `${pedido} · pedidos/orçamentos/conversas: ${termSafe(String(c.pedidos ?? 0), 6)}/${termSafe(String(c.orcamentos ?? 0), 6)}/${termSafe(String(c.conversas ?? 0), 6)}`;
};
/** Declaração/revogação fiscal (S-3 do #88): como foi confirmada e de onde veio — "via" ausente = registro anterior à 2ª rodada. */
const fiscalDetail = (after: Record<string, unknown>) => {
  const o = (after.origem && typeof after.origem === "object" ? after.origem : {}) as Record<string, unknown>;
  const s = (v: unknown, max = 40) => termSafe(String(v ?? "?"), max) || "?";
  return `via: ${s(after.via, 12)} · terminal: ${o.terminal === true ? "sim" : o.terminal === false ? "não" : "?"} · máquina: ${s(o.maquina)} · usuário do sistema: ${s(o.usuarioSistema)}`
    + ` · NODE_ENV/APP_ENV: ${s(o.nodeEnv, 20)}/${s(o.appEnv, 20)}${notProduction(o)}`;
};

/**
 * `limit` = últimas ocorrências POR AÇÃO (padrão 5; com `action`, padrão 50). `action` = só aquela ação (`--acao`).
 */
export async function securityAuditSummary(p: { since: Date; until?: Date; limit?: number; action?: string }): Promise<SecurityAuditSummary> {
  const until = p.until ?? new Date();
  const period = { createdAt: { gte: p.since, lte: until } };
  const where = p.action ? { ...period, action: p.action } : { ...period, OR: [{ action: { in: EXACT } }, ...PREFIXES.map((x) => ({ action: { startsWith: x } }))] };
  const counts = await db.auditLog.groupBy({ by: ["action"], where, _count: { _all: true } });
  const groups = GROUPS.map((g) => ({ title: g.title, items: counts.filter((c) => inGroup(g, c.action))
    .map((c) => ({ action: c.action, count: c._count._all })).sort((a, b) => b.count - a.count || a.action.localeCompare(b.action)) }));
  const per = Math.max(1, Math.min(200, p.limit ?? (p.action ? 50 : 5)));   // o comando já recusa acima de 200 (N-4)
  const rows = (await Promise.all(counts.map((c) => db.auditLog.findMany({ where: { ...period, action: c.action }, orderBy: { createdAt: "desc" }, take: per,
    select: { id: true, createdAt: true, action: true, actorId: true, ip: true, after: true, before: true, entityId: true, entityType: true } }))))
    .flat().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
  // MÉDIA-1 do #98: registro fiscal com data no FUTURO nunca some do relatório (o período termina em "agora"); a prontidão fica BLOQUEADA enquanto ele existir
  const futureIds = new Set<string>();
  const wantFuture = !p.action || p.action === "fiscal.manual_invoice.declared" || p.action === "fiscal.manual_invoice.revoked";     // com --acao de outra coisa, não mistura
  const future = wantFuture ? await db.auditLog.findMany({ where: { action: p.action ?? { in: ["fiscal.manual_invoice.declared", "fiscal.manual_invoice.revoked"] }, createdAt: { gt: until } },
    orderBy: { createdAt: "desc" }, take: 20, select: { id: true, createdAt: true, action: true, actorId: true, ip: true, after: true, before: true, entityId: true, entityType: true } }) : [];
  for (const f of future) { futureIds.add(f.id); rows.unshift(f); }
  const ids = [...new Set([...rows.map((r) => r.actorId), ...rows.filter((r) => r.entityType === "user").map((r) => r.entityId)].filter((x): x is string => !!x && /^[0-9a-f-]{36}$/i.test(x)))];
  const people = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } });
  const users = new Map(people.map((u) => [u.id, `${termSafe(u.name, 60)} <${u.email}>`]));
  const emails = new Map(people.map((u) => [u.id, u.email]));
  // aviso ao dono de cada registro fiscal (S-3): a linha `alert.fiscal_notice` aponta para o registro (`after.registro`)
  const currentRefs = new Map<string, string | null>();
  if (rows.some((r) => r.action === "alert.fiscal_notice")) {
    try {
      const { alertsOwnDestination, ownerDestination } = await import("@/modules/security-alerts/alerts.service");
      const { auditEmailRef } = await import("@/modules/customers/customer-auth.service");
      const own = await alertsOwnDestination(); const owner = await ownerDestination();
      currentRefs.set("alerts_email", own ? auditEmailRef("fiscal_notice", own) : null); currentRefs.set("owner_email", owner ? auditEmailRef("fiscal_notice", owner) : null);
      currentRefs.set("alerts_email+owner_email", own ? auditEmailRef("fiscal_notice", own) : null);
    } catch { currentRefs.clear(); }                            // sem o destino atual, o relatório não afirma "confere" nem "não confere"
  }
  const noticeResult = new Map<string, unknown>();
  if (rows.some((r) => r.action === "fiscal.manual_invoice.declared" || r.action === "fiscal.manual_invoice.revoked"))
    for (const n of await db.auditLog.findMany({ where: { action: "alert.fiscal_notice", createdAt: { gte: p.since } }, select: { after: true } })) {
      const a = (n.after ?? {}) as Record<string, unknown>; if (typeof a.registro === "string") noticeResult.set(a.registro, a.result);
    }
  const recent = rows.map((r) => {
    const after = (r.after ?? {}) as Record<string, unknown>;
    const before = (r.before ?? {}) as Record<string, unknown>;
    const conta = r.entityType === "user" && r.entityId && ACCOUNT_TARGET.has(r.action) ? emails.get(r.entityId) ?? null : null;
    // só o que ajuda a enxergar o ataque, nunca o conteúdo inteiro do registro
    const parts = [
      r.action.startsWith("auth.login.failed") || r.action === "auth.login.rate_limited" ? (typeof after.email === "string" ? `e-mail digitado: ${termSafe(after.email, 80)}` : null) : null,
      conta ? `conta: ${termSafe(conta, 80)}` : null,
      r.action === "user.created" && roleList(after.roles) ? `papéis: ${roleList(after.roles)}` : null,
      r.action === "user.roles.changed" ? `papéis: ${roleList(before.roles) ?? "?"} → ${roleList(after.roles) ?? "?"}` : null,
      r.action === "auth.owner_restored" && Array.isArray(after.deactivated) ? `desativados (${after.deactivated.length}): ${roleList(after.deactivated) || "nenhum"}` : null,
      r.action === "auth.login.new_device" && typeof after.device === "string" ? `${termSafe(after.device, 60)} (${termSafe(String(after.method ?? ""), 20)})` : null,
      r.action === "setting.updated" && r.entityId ? `campo: ${termSafe(r.entityId, 60)}` : null,
      r.action === "auth.sessions.revoked_all" ? `sessões encerradas: ${termSafe(String(after.count ?? "?"), 12)}` : null,
      r.action.startsWith("fiscal.") ? fiscalDetail(after) + (r.action === "fiscal.manual_invoice.declared" || r.action === "fiscal.manual_invoice.revoked" ? fiscalNoticeOf(noticeResult.get(r.id), after) : "") + (futureIds.has(r.id) ? " · ATENÇÃO: DATA NO FUTURO (a prontidão fica bloqueada até alguém conferir o banco)" : "") : null,
      r.action === "alert.fiscal_notice" ? fiscalNoticeDetail(after, currentRefs) : null,
      r.action === "privacy.export" ? privacyDetail(after) : null,
      r.action.startsWith("privacy.anonymiz") ? anonymizeDetail(after) : null,
    ].filter((x): x is string => !!x);
    const by = typeof after.by === "string" ? termSafe(after.by, 80) : null;
    const actor = r.actorId ? users.get(r.actorId) ?? r.actorId : by ? `sistema (por: ${by})` : "sistema";
    return { at: r.createdAt, action: r.action, actor, ip: r.ip ? termSafe(r.ip, 45) : null, detail: parts.length ? parts.join(" · ") : null };
  });
  return { since: p.since, until, ...(p.action ? { action: p.action } : {}), groups, recent };
}

/**
 * Período do comando (`pnpm ops:security-audit`): `--horas N` (padrão 24) OU `--desde AAAA-MM-DD [--ate AAAA-MM-DD]`,
 * `--limite N` (últimas por ação) e `--acao <ação>` (só uma ação). Revisão do #72 (B-7): data inexistente, fim antes do início e
 * opções que se anulam são recusados.
 */
export function parseAuditPeriod(argv: readonly string[], now = new Date()): { since: Date; until?: Date; limit?: number; action?: string } | { error: string } {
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
  const known = new Set(["--horas", "--desde", "--ate", "--limite", "--acao"]);
  for (let i = 0; i < argv.length; i += 2) if (!known.has(argv[i]) || argv[i + 1] === undefined || argv[i + 1].startsWith("--")) return { error: `Opção desconhecida ou sem valor: ${argv[i]} (use --horas, --desde, --ate, --limite, --acao).` };
  const horas = arg("--horas"); const desde = arg("--desde"); const ate = arg("--ate"); const limite = arg("--limite"); const acao = arg("--acao");
  if (horas !== undefined && (desde !== undefined || ate !== undefined)) return { error: "Use --horas OU --desde/--ate, não os dois." };
  if (horas !== undefined && !/^\d{1,4}$/.test(horas)) return { error: "--horas precisa ser um número (ex.: 72)." };
  if (limite !== undefined && !/^(?:[1-9]\d?|1\d\d|200)$/.test(limite)) return { error: "--limite precisa ser um número de 1 a 200 (ex.: 20)." };
  if (acao !== undefined && !/^[a-z][a-z0-9_.]{2,79}$/.test(acao)) return { error: "--acao precisa ser o nome de uma ação (ex.: user.created)." };
  if (ate !== undefined && desde === undefined) return { error: "--ate precisa de --desde." };
  const since = desde !== undefined ? day(desde, false) : new Date(now.getTime() - Number(horas ?? 24) * 3_600_000);
  if (!since) return { error: `Data inválida: ${desde} (use AAAA-MM-DD, uma data que existe).` };
  const until = ate !== undefined ? day(ate, true) : undefined;
  if (until === null) return { error: `Data inválida: ${ate} (use AAAA-MM-DD, uma data que existe).` };
  if (until && until < since) return { error: "--ate é antes de --desde." };
  return { since, ...(until ? { until } : {}), ...(limite ? { limit: Number(limite) } : {}), ...(acao ? { action: acao } : {}) };
}

const when = (d: Date) => d.toLocaleString("pt-BR", { timeZone: STORE_TIMEZONE, dateStyle: "short", timeStyle: "short" });

/** Texto para o terminal. */
export function formatSecurityAudit(s: SecurityAuditSummary): string {
  const out = [`Auditoria de segurança — de ${when(s.since)} a ${when(s.until)} (horário de Brasília)${s.action ? ` — só a ação ${termSafe(s.action, 80)}` : ""}`, ""];
  for (const g of s.groups) {
    if (s.action && g.items.length === 0) continue;
    out.push(`${g.title}:`);
    if (g.items.length === 0) out.push("  nenhuma ocorrência");
    for (const i of g.items) out.push(`  ${termSafe(i.action, 60).padEnd(36)} ${i.count}`);
    out.push("");
  }
  out.push(`Últimas ocorrências (${s.recent.length}, as mais recentes de cada ação):`);
  if (s.recent.length === 0) out.push("  nenhuma");
  for (const r of s.recent) out.push(`  ${when(r.at)}  ${termSafe(r.action, 60)}  ${termSafe(r.actor, 120)}${r.ip ? `  IP ${termSafe(r.ip, 45)}` : ""}${r.detail ? `  — ${termSafe(r.detail, DETAIL_MAX)}` : ""}`);
  return out.join("\n");
}
