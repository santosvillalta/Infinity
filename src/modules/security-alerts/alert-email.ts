/**
 * E-mail dos alertas de segurança (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §3): PURO. Monta, no layout único da loja, o
 * resumo de um grupo de eventos da auditoria. NUNCA leva senha, hash, token, código, CPF/CNPJ, IP completo, user-agent cru,
 * e-mail/telefone/endereço em claro nem texto livre vindo de fora; só máscaras, contagens, papéis, valores de estorno e, no alerta de dinheiro,
 * o NÚMERO do pedido (o que o dono vê no painel; M-2 da revisão do #86).
 */
import { formatBRL } from "@/lib/money";
import { alertConfig, type AlertKind } from "@config/security-alerts";
import { renderEmail, withoutContacts, type EmailBlock, type EmailBrand, type RenderedEmail } from "@/modules/notifications/email-layout";
import { accountOf, asUuid, occurrencesOf, orderRefOf, refundCents, type AuditRow } from "./alert-rules";
import { deviceLabel, maskAccount, maskCompanyValue, maskIp, plainLine } from "./mask";
import { storeDefaults } from "@config/store";
import { DESTINATION_FULL_TEXT } from "@/modules/backup/ports/backup-destination";

const SUBJECT: Record<AlertKind, string> = {
  login_failures: "Alerta de segurança: tentativas de login erradas no painel",
  new_device: "Alerta de segurança: login novo no painel",
  refunds: "Alerta de segurança: estornos fora do normal",
  payment_anomaly: "Alerta de segurança: atenção no dinheiro (pagamento ou webhook)",
  role_change: "Alerta de segurança: acesso de usuário do painel mudou",
  company_change: "Alerta de segurança: dados da empresa mudaram",
  mfa: "Alerta de segurança: segundo fator (2FA) do painel",
  ops_failure: "Alerta: atenção na operação da loja (algo falhou)",
};
const TITLE: Record<AlertKind, string> = {
  login_failures: "Tentativas de login erradas no painel", new_device: "Login novo no painel", refunds: "Estornos fora do normal",
  payment_anomaly: "Atenção no dinheiro (pagamento ou webhook)", role_change: "Acesso de usuário do painel mudou", company_change: "Dados da empresa mudaram", mfa: "Segundo fator (2FA) do painel",
  ops_failure: "Atenção na operação da loja",
};
const CTA: Record<AlertKind, { label: string; path: string }> = {
  login_failures: { label: "Ver usuários e acessos", path: "/admin/usuarios" }, new_device: { label: "Ver usuários e acessos", path: "/admin/usuarios" },
  refunds: { label: "Ver pedidos", path: "/admin/pedidos" }, payment_anomaly: { label: "Abrir Pedidos", path: "/admin/pedidos" },   // sem pedido achado; com pedido, o botão abre o pedido (abaixo). Pedidos, e não o Status da loja: este exige permissão de configuração
  role_change: { label: "Ver usuários e acessos", path: "/admin/usuarios" }, company_change: { label: "Ver dados da empresa", path: "/admin/empresa" },
  mfa: { label: "Ver usuários e acessos", path: "/admin/usuarios" },
  ops_failure: { label: "Ver o Status da loja", path: "/admin/status" },
};
const IF_NOT_YOU: Record<AlertKind, string> = {
  login_failures: "Se não foi você ou sua equipe, troque as senhas do painel e confira quem tem acesso.",
  new_device: "Se não foi você ou sua equipe, troque a senha dessa conta agora e confira quem tem acesso.",
  refunds: "Se você não reconhece estes estornos, confira quem tem acesso ao painel e os pedidos envolvidos.",
  payment_anomaly: "Confira o pagamento em cada pedido citado (e, onde não há pedido, no Status da loja) antes de preparar ou enviar.",
  role_change: "Se não foi você, troque as senhas do painel e confira quem tem acesso.",
  company_change: "Se não foi você ou alguém da sua equipe, troque as senhas do painel e confira os dados da empresa agora.",
  mfa: "Bloqueio por erros de código = alguém acertou a senha e errou o segundo fator: troque a senha dessa conta. Se não foi você ou sua equipe, confira quem tem acesso.",
  ops_failure: "Não é, por si só, sinal de invasão: alguma parte da loja falhou. Se o aviso se repetir, chame o técnico (ele vê o motivo nos registros do servidor).",
};
/** R-23 completo (ALERTAS_SEGURANCA_EMAIL.md §9): o que cada sinal de operação quer dizer, em linguagem simples */
const OPS_LABEL: Record<string, string> = {
  "ops.http_5xx": "erro no servidor (uma página ou ação respondeu erro)", "ops.job_failed": "tarefa automática com erro",
  "ops.webhook_rejected": "aviso do Mercado Pago recusado (assinatura inválida — se repetir, confira a chave secreta do webhook)",
  "ops.webhook_error": "falha nossa ao tratar um aviso do Mercado Pago (ele manda de novo)",
  "ops.shipping_auth_failed": "o Melhor Envio recusou o token (vencido ou apagado?) — o frete caiu para a tabela própria ou a retirada",
  "email.failed": "e-mail ao cliente que não saiu", "checkout_session.create.failed": "o Mercado Pago recusou criar um pagamento no checkout",
  "backup.offsite.failed": "backup fora do servidor falhou", "ops.backup_config_invalid": "configuração do backup fora do servidor inválida (o backup não roda)",
  "ops.worker_stalled": "as tarefas automáticas (worker) ficaram paradas — nesse tempo reservas não expiraram e pagamentos não foram buscados; confira os pedidos aguardando pagamento", "backup.retention.failed": "limpeza dos backups antigos falhou",
  "ops.ml_reconnect_required": "a autorização do Mercado Livre venceu ou foi revogada — abra Integrações e clique em Conectar com o Mercado Livre (a leitura de anúncios e vendas parou)",
};
const FIELD_LABEL: Record<string, string> = {
  "store.whatsapp_number": "WhatsApp", "store.email": "E-mail de contato", "store.address": "Endereço", "store.pickup_address": "Endereço de retirada",
  "store.origin_zip": "CEP de origem", "notifications.owner_email": "E-mail de avisos", "notifications.alerts_email": "E-mail de alertas de segurança",
  "store.name": "Nome da loja", "store.legal_name": "Razão social", "store.cnpj": "CNPJ",
};
const PAYMENT_LABEL: Record<string, string> = {
  "payment.webhook.amount_mismatch": "valor do pagamento diferente do esperado", "checkout_session.failed_but_charged": "cobrança aprovada em sessão que falhou",
  "checkout_charge.orphan": "cobrança sem pedido", "checkout_session.create.unknown": "resultado desconhecido ao criar o pagamento",
  "refund.provider_amount_divergence": "valor do estorno diferente no provedor de pagamento",
  "payment.exception.opened.paid_without_stock": "pagamento aprovado sem estoque", "payment.exception.opened.paid_on_cancelled_order": "pagamento recebido em pedido cancelado",
  "payment.exception.opened.unmatched_provider_payment": "pagamento no provedor sem pedido correspondente",
  "payment.attach.amount_mismatch": "divergência de valor ao conferir a cobrança", "checkout_session.env_mismatch": "cobrança de conta ou ambiente inesperado do Mercado Pago",
  "payment.refunded.without_settlement": "estorno sem a liquidação esperada", "checkout_charge.dispute_open": "cobrança em disputa",
  "checkout_charge.held": "cobrança retida na conferência", "payment.refund_effects_held": "estorno com efeitos retidos para conferência",
  "refund.failed": "estorno recusado pelo provedor de pagamento (o cliente NÃO recebeu)", "refund.unknown": "estorno com resultado desconhecido (conferir no Mercado Pago)",
  "refund.reconciled.failed": "estorno recusado na conferência com o provedor",
};

const ORDER_NUMBER = /^\d{1,19}$/;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** "15/10/2026 11:57" no horário de Brasília. */
export function brt(d: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

export type AlertEmailInput = {
  kind: AlertKind; events: AuditRow[];
  /** contagem total do grupo (pode ser maior que `events`: o e-mail lista só os mais recentes) */
  total: number; now: Date; base: string;
  /** a leitura bateu no teto de linhas: o total é "N ou mais" (nunca uma contagem exata que não é) */
  capped?: boolean;
  /** id do usuário do painel → nome (só do cadastro da equipe) */
  names: Record<string, string>; brand?: EmailBrand;
  /** alerta de dinheiro: id da LINHA DE AUDITORIA → pedido (id + número), de `resolveAlertOrders`; sem a chave = sem pedido ligado */
  orders?: Record<string, { id: string; number: string }>;
  /** destinatário que recebe por ter sido o e-mail ANTERIOR de avisos */
  previousDestination?: boolean;
};

export function buildAlertEmail(i: AlertEmailInput): RenderedEmail {
  const { kind } = i;
  // nome do cadastro da equipe: uma linha, sem controle nem direção de texto, até 60 caracteres (B-2 da revisão do #70)
  const name = (id: string | null, fallback: string) => (id && plainLine(i.names[id])) || fallback;
  const events = [...i.events].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const listed = events.slice(0, alertConfig.maxListed);
  const total = Math.max(i.total, events.length);
  const since = events.length ? brt(events[events.length - 1]!.createdAt) : brt(i.now);
  const blocks: EmailBlock[] = [];
  // alerta de dinheiro: quantas ocorrências a lista cobre e o pedido que o botão abre (a ocorrência mais recente que TEM pedido)
  let moneyShown = 0; let moneyOrder: { id: string; number: string } | null = null;
  const count = total === 1 ? `Houve 1 ocorrência em ${since} (horário de Brasília).` : `Foram ${thousands(total)}${i.capped ? " ou mais" : ""} ocorrências desde ${since} (horário de Brasília).`;

  if (kind === "login_failures") {
    const failed = events.filter((e) => e.action === "auth.login.failed"); const blocked = events.filter((e) => e.action === "auth.login.rate_limited");
    const accounts = new Map<string, number>(); for (const e of events) { const a = accountOf(e); accounts.set(a, (accounts.get(a) ?? 0) + 1); }
    const ips = [...new Set(events.map((e) => maskIp(e.ip)))].slice(0, 3);
    blocks.push({ kind: "p", text: count },
      { kind: "p", text: `${plural(failed.length, "tentativa errada", "tentativas erradas")} de senha${blocked.length ? `, ${plural(blocked.length, "bloqueio temporário", "bloqueios temporários")} por excesso de tentativas` : ""}.` },
      { kind: "facts", rows: [{ label: "Contas visadas", value: [...accounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a, n]) => `${a === "?" ? "conta não identificada" : maskAccount(a)} (${n})`).join(", ") },
        { label: "Origem (IP mascarado)", value: ips.join(", ") }] });
  } else if (kind === "new_device") {
    blocks.push({ kind: "p", text: count }, { kind: "facts", rows: listed.map((e) => ({ label: brt(e.createdAt),
      value: `${name(e.actorId, "um usuário do painel")} · ${deviceLabel(e.userAgent)} · ${maskIp(e.ip)}` })) });
  } else if (kind === "mfa") {
    const lines = listed.map((e) => {
      const after = obj(e.after); const t = brt(e.createdAt);
      const who = name(e.entityId ?? e.actorId, "um usuário do painel"); const by = name(e.actorId, "um administrador");
      if (e.action === "auth.mfa.enabled") return `${t} — ${who} ativou o segundo fator (2FA) da conta.`;
      if (e.action === "auth.mfa.changed") return `${t} — ${who} trocou o segundo fator (2FA) da conta.`;
      if (e.action === "auth.mfa.recovery_regenerated") return `${t} — ${who}: novos códigos de recuperação do 2FA gerados.`;
      if (e.action === "auth.login.second_factor_failed") return `${t} — ${who}: código do segundo fator errado ao entrar (a senha estava certa).`;
      if (e.action === "auth.stepup.session_revoked") return `${t} — a sessão de ${name(typeof after.userId === "string" ? after.userId : null, "um usuário do painel")} foi encerrada por erros do código ao confirmar uma ação sensível (reautenticação).`;
      if (e.action === "auth.sessions.revoked_all") return `${t} — ${by} encerrou todas as sessões abertas do painel${typeof after.count === "number" && Number.isFinite(after.count) ? ` (${plural(after.count, "sessão encerrada", "sessões encerradas")})` : ""}.`;
      if (e.action === "auth.mfa.locked") { const n = typeof after.failures === "number" && Number.isFinite(after.failures) ? after.failures : null; return `${t} — a conta de ${who} foi bloqueada por ${n ?? "vários"} erros do código do segundo fator (alguém acertou a senha e errou o código).`; }
      if (e.action === "auth.mfa.recovery_used") return `${t} — ${who}: código de recuperação usado para entrar.`;
      if (e.action === "auth.mfa.reset_breakglass") return `${t} — redefinição de emergência do segundo fator de ${who} (${e.actorId ? `feita por ${by}` : "feita fora do painel, direto no servidor"}).`;
      return `${t} — o segundo fator de ${who} foi redefinido por ${by}.`;
    });
    const ips = [...new Set(events.map((e) => maskIp(e.ip)))].slice(0, 3);
    blocks.push({ kind: "p", text: count }, { kind: "p", text: lines.join("\n") }, { kind: "facts", rows: [{ label: "Origem (IP mascarado)", value: ips.join(", ") }] });
  } else if (kind === "refunds") {
    const cents = events.map(refundCents).filter((c): c is number => c !== null);
    const who = [...new Set(events.map((e) => name(e.actorId, "")).filter(Boolean))].slice(0, 3);
    blocks.push({ kind: "p", text: `${plural(total, "estorno pedido", "estornos pedidos")} no painel desde ${since} (horário de Brasília).` },
      { kind: "facts", rows: [...(cents.length ? [{ label: "Total estornado", value: formatBRL(cents.reduce((s, c) => s + c, 0)) }, { label: "Maior estorno", value: formatBRL(Math.max(...cents)) }] : []),
        ...(who.length ? [{ label: "Quem pediu", value: who.join(", ") }] : [])] });
  } else if (kind === "payment_anomaly") {
    const labelOf = (e: AuditRow) => PAYMENT_LABEL[e.action] ?? (e.action.startsWith(alertConfig.paymentExceptionPrefix) ? "exceção de pagamento aberta" : "ocorrência de pagamento");
    // 1) resumo "N × motivo" sobre TODAS as ocorrências (M-1 da revisão do #97): nenhum motivo raro (disputa, pago sem estoque) some numa enxurrada
    const byReason = new Map<string, number>();
    for (const e of events) byReason.set(labelOf(e), (byReason.get(labelOf(e)) ?? 0) + 1);
    // 2) por pedido: uma linha por pedido e motivo, nas ocorrências mais recentes (as que tiveram o pedido procurado)
    //    três estados (M-2): pedido ACHADO / "sem pedido ligado" (a auditoria não cita pedido) / "pedido não identificado" (cita, mas a consulta falhou ou não achou)
    //    o pedido só vale com UUID e número de dígitos (vira texto e link)
    const found = (e: AuditRow) => { const o = i.orders?.[e.id]; const id = o ? asUuid(o.id) : null; return o && id && ORDER_NUMBER.test(String(o.number)) ? { id, number: String(o.number) } : null; };
    const groups = new Map<string, { order: { id: string; number: string } | null; state: "found" | "none" | "unknown"; label: string; n: number; last: Date }>();
    for (const e of events.slice(0, alertConfig.maxOrderLookups)) {
      const order = found(e); const state = order ? "found" : orderRefOf(e) ? "unknown" : "none"; const label = labelOf(e);
      const key = `${state}|${order?.id ?? "-"}|${label}`;
      const g = groups.get(key); if (g) g.n++; else groups.set(key, { order, state, label, n: 1, last: e.createdAt });
    }
    const all = [...groups.values()];                                   // na ordem da ocorrência mais recente de cada grupo
    const shown = all.slice(0, alertConfig.maxListed);
    moneyShown = shown.reduce((sum, g) => sum + g.n, 0); moneyOrder = all.find((g) => g.order)?.order ?? null;
    const where = (g: (typeof all)[number]) => (g.state === "found" ? `Pedido #${g.order!.number}` : g.state === "unknown" ? "Pedido não identificado — procure em Pedidos" : "Sem pedido ligado (veja o Status da loja)");
    blocks.push({ kind: "p", text: count }, { kind: "p", text: [...byReason.entries()].sort((a, b) => b[1] - a[1]).map(([l, n]) => `${n} × ${l}`).join("\n") },
      { kind: "p", text: shown.map((g) => `${brt(g.last)} — ${where(g)}: ${g.label}${g.n > 1 ? ` (${g.n} ocorrências)` : ""}.`).join("\n") });
  } else if (kind === "ops_failure") {
    // resumo "N × motivo" sobre TODAS as ocorrências (somando a contagem dos sinais `ops.*`) e uma linha por ocorrência listada, com o
    // nome do job ou a rota-padrão e o código HTTP — nunca a mensagem de erro (pode ter dado de cliente)
    const labelOf = (e: AuditRow) => {
      // backup sem espaço no destino (12/11/2026: Drive cheio, 4 noites sem cópia): a causa vem de uma lista FECHADA gravada pelo serviço
      // (`cause` + destino conhecido) — nunca o texto de erro do provedor; qualquer outro valor mantém o rótulo genérico
      if (e.action === "backup.offsite.failed") {
        const a = obj(e.after);
        if (a.cause === "destination_full") {
          const dest = typeof a.destination === "string" && Object.hasOwn(DESTINATION_FULL_TEXT, a.destination) ? DESTINATION_FULL_TEXT[a.destination as keyof typeof DESTINATION_FULL_TEXT] : "o destino das cópias está sem espaço — libere espaço ou amplie o plano";
          return `${OPS_LABEL[e.action]}: ${dest}`;
        }
      }
      return OPS_LABEL[e.action] ?? "falha na operação";
    };
    const byReason = new Map<string, number>(); let occ = 0;
    for (const e of events) { const n = occurrencesOf(e); occ += n; byReason.set(labelOf(e), (byReason.get(labelOf(e)) ?? 0) + n); }
    const extra = (e: AuditRow) => {
      if (!e.action.startsWith(alertConfig.opsPrefix)) return "";
      const a = obj(e.after); const key = plainLine(a.key); const st = typeof a.status === "number" && Number.isInteger(a.status) ? a.status : null; const n = occurrencesOf(e);
      return [key, st !== null ? `código ${st}` : "", n > 1 ? `${n} vezes` : ""].filter(Boolean).join(" · ");
    };
    blocks.push({ kind: "p", text: occ === 1 ? `Houve 1 ocorrência em ${since} (horário de Brasília).` : `Foram ${thousands(occ)}${i.capped ? " ou mais" : ""} ocorrências desde ${since} (horário de Brasília).` },
      { kind: "p", text: [...byReason.entries()].sort((a, b) => b[1] - a[1]).map(([l, n]) => `${n} × ${l}`).join("\n") },
      { kind: "p", text: listed.map((e) => { const x = extra(e); return `${brt(e.createdAt)} — ${labelOf(e)}${x ? ` (${x})` : ""}.`; }).join("\n") });
  } else if (kind === "role_change") {
    blocks.push({ kind: "p", text: count }, { kind: "p", text: listed.map((e) => {
      const who = name(e.actorId, "um usuário do painel"); const after = obj(e.after); const before = obj(e.before);
      if (e.action === "user.created") return `${brt(e.createdAt)} — ${who} criou o usuário ${typeof after.name === "string" && after.name ? after.name : "novo"} com os papéis ${strs(after.roles).join(", ") || "nenhum"}.`;
      if (e.action === "user.deactivated") return `${brt(e.createdAt)} — ${who} desativou o usuário ${name(e.entityId, "um usuário")}.`;
      if (e.action === "user.activated") return `${brt(e.createdAt)} — ${who} reativou o usuário ${name(e.entityId, "um usuário")}.`;
      if (e.action === "user.password.reset") return `${brt(e.createdAt)} — ${who} redefiniu a senha de ${name(e.entityId, "um usuário")}.`;
      return `${brt(e.createdAt)} — ${who} mudou os papéis de ${name(e.entityId, "um usuário")}: ${strs(before.roles).join(", ") || "nenhum"} → ${strs(after.roles).join(", ") || "nenhum"}.`;
    }).join("\n") });
  } else {
    const actors = [...new Set(listed.map((e) => name(e.actorId, "")).filter(Boolean))];
    // M-1 da revisão do #70: a máscara pode esconder a troca (mesmo DDD e final, mesma inicial e domínio): valor diferente com a MESMA
    // máscara não parece "nada mudou" — o e-mail diz que mudou e manda conferir no painel
    const companyValue = (e: AuditRow) => {
      const key = e.entityId ?? ""; const before = obj(e.before).value; const after = obj(e.after).value;
      const mb = maskCompanyValue(key, before); const ma = maskCompanyValue(key, after);
      const differs = String(before ?? "").trim() !== String(after ?? "").trim();
      return mb === ma && differs && mb !== "alterado" ? `MUDOU — os trechos visíveis coincidem (${ma}): confira no painel` : `${mb} → ${ma}`;
    };
    blocks.push({ kind: "p", text: count }, { kind: "facts", rows: listed.map((e) => ({ label: FIELD_LABEL[e.entityId ?? ""] ?? "Dado da empresa", value: companyValue(e) })) },
      ...(actors.length ? [{ kind: "p", text: `Quem alterou: ${actors.join(", ")}.` } as EmailBlock] : []));
  }
  // tipos com lista (aparelho, papéis, Empresa): o que passou do limite listado; tipos resumidos (login, estorno, dinheiro): o que
  // ficou fora da contagem detalhada (varredura limitada pelo teto de linhas)
  const itemized = kind === "new_device" || kind === "role_change" || kind === "company_change" || kind === "mfa" || kind === "ops_failure";
  const rest = total - (kind === "payment_anomaly" ? moneyShown : itemized ? listed.length : events.length);
  if (rest > 0 && !i.capped) blocks.push({ kind: "p", text: `… e mais ${plural(rest, "ocorrência", "ocorrências")} (veja o histórico no painel).` });
  if (i.capped) blocks.push({ kind: "p", text: "A lista foi cortada pelo limite de leitura: houve pelo menos esta quantidade (veja o histórico completo no painel)." });
  if (i.previousDestination) blocks.push({ kind: "note", text: "Você recebe este aviso porque este era o e-mail de avisos da loja antes da mudança." });
  blocks.push({ kind: "note", text: `${IF_NOT_YOU[kind]} Este aviso é só informativo: nada foi bloqueado nem alterado por ele.` });
  const cta = kind === "payment_anomaly" && moneyOrder ? { label: `Abrir o pedido #${moneyOrder.number}`, path: `/admin/pedidos/${moneyOrder.id}` } : CTA[kind];
  // SEM os contatos de Empresa no rodapé (R-121, decisão do dono de 16/10): o alerta de "dados da Empresa mudaram" não pode
  // imprimir o WhatsApp/e-mail que alguém acabou de trocar; o botão leva ao painel, e quem recebe é a própria loja
  return renderEmail({ subject: SUBJECT[kind], title: TITLE[kind], brand: i.brand ? withoutContacts(i.brand) : undefined, blocks, cta: { label: cta.label, href: `${i.base.replace(/\/$/, "")}${cta.path}` },
    footer: `${storeDefaults.name} — aviso automático de segurança para a loja.` });
}
