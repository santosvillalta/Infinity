/**
 * Alertas de segurança por e-mail ao dono — o E-MAIL (puro): o que leva, o que nunca leva (R-111 e regra do dono: nada de
 * senha, token, CPF, IP completo, e-mail de cliente em claro), tudo escapado, link só do próprio site, agrupado com contagem.
 */
import { describe, expect, it } from "vitest";
import { buildAlertEmail } from "../alert-email";
import { deviceLabel, maskAccount, maskAddress, maskCompanyValue, maskIp, maskPhone } from "../mask";
import type { AlertKind, AuditRow } from "../alert-rules";
import { formatBRL } from "@/lib/money";
import { buildBrand } from "@/modules/notifications/email-layout";

const BASE = "https://loja.exemplo.com";
const NOW = new Date("2026-10-15T15:00:00Z");                      // 12:00 em Brasília
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
let seq = 0;
const row = (action: string, minAgo: number, extra: Partial<AuditRow> = {}): AuditRow => ({
  id: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`, action, actorType: "system", actorId: null, entityType: "user", entityId: null,
  before: null, after: null, ip: "203.0.113.45", userAgent: null, createdAt: new Date(NOW.getTime() - minAgo * 60_000), ...extra });
const names = { u1: "Ana Souza", a1: "Eduardo", u2: "Maria <b>Lima</b>" };
// o link do botão só vale se for do site da marca (layout único): aqui a marca é a do BASE de teste
const mail = (kind: AlertKind, events: AuditRow[], extra: { total?: number; orders?: Record<string, { id: string; number: string }> } = {}) => buildAlertEmail({ kind, events, total: extra.total ?? events.length, now: NOW, base: BASE, names, brand: buildBrand({}, BASE), orders: extra.orders });
/** o que NUNCA pode aparecer em nenhum alerta */
const FORBIDDEN = [/password|passwordHash|\$argon2|hash/i, /token|secret|segredo/i, /Mozilla|AppleWebKit|Win64/, /\b203\.0\.113\.45\b/, /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/, /dono@exemplo\.com|ana\.cliente@exemplo\.com/];
function expectClean(label: string, e: { subject: string; text: string; html: string }) {
  for (const re of FORBIDDEN) { expect(e.subject, `${label} assunto`).not.toMatch(re); expect(e.text, `${label} texto`).not.toMatch(re); expect(e.html, `${label} html`).not.toMatch(re); }
  expect(e.html, `${label} sem script`).not.toMatch(/<script|onerror=|javascript:/i);
  for (const l of [...e.html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => m[1]!)) expect(l.startsWith(BASE) || l.startsWith("https://wa.me/") || l.startsWith("mailto:"), `${label} link ${l}`).toBe(true);
  expect(e.html + e.text, `${label} sem lixo`).not.toMatch(/undefined|\[object|\bNaN\b/);
}

describe("máscaras", () => {
  it("IP: o final fica oculto (v4 e v6); ausente → 'não informado'", () => {
    expect(maskIp("203.0.113.45")).toBe("203.0.113.*");
    expect(maskIp("2001:db8:abcd:12::1")).toBe("2001:db8:*");
    expect(maskIp(null)).toBe("não informado");
    expect(maskIp("lixo")).toBe("não informado");
  });
  it("conta: primeira letra + *** + domínio; inválido → 'conta não identificada'", () => {
    expect(maskAccount("dono@exemplo.com")).toBe("d***@exemplo.com");
    expect(maskAccount("sem-arroba")).toBe("conta não identificada");
    expect(maskAccount(null)).toBe("conta não identificada");
  });
  it("telefone: DDD + final; endereço: 8 primeiras letras; valor da Empresa pela chave", () => {
    expect(maskPhone("+55 11 91234-5678")).toBe("(11) 9****-5678");
    expect(maskPhone("1133334444")).toBe("(11) ****-4444");
    expect(maskAddress("Rua das Flores, 100, Centro, São Paulo")).toBe("Rua das …");
    expect(maskCompanyValue("store.whatsapp_number", "5511912345678")).toBe("(11) 9****-5678");
    expect(maskCompanyValue("store.email", "loja@exemplo.com")).toBe("l***@exemplo.com");
    expect(maskCompanyValue("notifications.owner_email", "dono@exemplo.com")).toBe("d***@exemplo.com");
    expect(maskCompanyValue("store.address", "Rua das Flores, 100")).toBe("Rua das …");
    expect(maskCompanyValue("store.origin_zip", "01001-000")).toBe("01001-***");
    expect(maskCompanyValue("store.whatsapp_number", "[CONFIGURAR_WHATSAPP]")).toBe("não configurado");
    expect(maskCompanyValue("store.email", null)).toBe("não configurado");
  });
  it("aparelho: navegador e sistema; desconhecido → 'aparelho não identificado'", () => {
    expect(deviceLabel(UA)).toBe("Chrome · Windows");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")).toBe("Safari · iPhone");
    expect(deviceLabel(null)).toBe("aparelho não identificado");
    expect(deviceLabel("curl/8.0")).toBe("aparelho não identificado");
  });
});

describe("login errado no painel", () => {
  const rows = [...[1, 2, 3, 4, 5].map((m) => row("auth.login.failed", m, { after: { email: "dono@exemplo.com" }, userAgent: UA })), row("auth.login.rate_limited", 1, { after: { email: "dono@exemplo.com", limit: "conta" } })];
  it("assunto, contagem, conta e IP mascarados, botão para o painel; nada proibido", () => {
    const e = mail("login_failures", rows);
    expect(e.subject).toBe("Alerta de segurança: tentativas de login erradas no painel");
    expect(e.text).toContain("6 ocorrências");
    expect(e.text).toContain("d***@exemplo.com");
    expect(e.text).toContain("203.0.113.*");
    expect(e.text).toMatch(/5 tentativas erradas/);
    expect(e.text).toMatch(/1 bloqueio/);
    expect(e.html).toContain(`href="${BASE}/admin/usuarios"`);
    expect(e.text).toMatch(/só informativo/);
    expectClean("login", e);
  });
});

describe("login novo (aparelho novo)", () => {
  it("quem, aparelho, IP mascarado e horário de Brasília; sem user-agent cru", () => {
    const e = mail("new_device", [row("auth.login.new_device", 3, { actorType: "user", actorId: "u1", entityId: "u1", userAgent: UA })]);
    expect(e.subject).toBe("Alerta de segurança: login novo no painel");
    expect(e.text).toContain("Ana Souza");
    expect(e.text).toContain("Chrome · Windows");
    expect(e.text).toContain("203.0.113.*");
    expect(e.text).toContain("15/10/2026 11:57");
    expectClean("device", e);
  });
});

describe("estornos", () => {
  it("quantidade, total, maior valor e janela; sem dado de cliente; botão para Pedidos", () => {
    const evs = [20_000, 150_000, 5_000].map((c, i) => row("refund.requested", i + 1, { actorType: "user", actorId: "u1", entityType: "order", entityId: `o${i}`, after: { amountCents: c, refundId: `r${i}`, reason: "cliente desistiu — João Silva 123.456.789-09" } }));
    const e = mail("refunds", evs);
    expect(e.subject).toBe("Alerta de segurança: estornos fora do normal");
    expect(e.text).toContain("3 estornos");
    expect(e.text).toContain(formatBRL(175_000));            // total
    expect(e.text).toContain(formatBRL(150_000));            // maior
    expect(e.text).not.toMatch(/João|123\.456/);              // o motivo (texto livre) nunca vai
    expect(e.html).toContain(`href="${BASE}/admin/pedidos"`);
    expectClean("refunds", e);
  });
});

describe("atenção no dinheiro (M-2 da revisão do #86: diz QUAL pedido e leva ao pedido)", () => {
  const O1 = "11111111-1111-4111-8111-111111111111"; const O2 = "22222222-2222-4222-8222-222222222222";
  const money = () => {
    const a = row("payment.webhook.amount_mismatch", 1, { entityType: "payment", entityId: "p1", after: { expected: 100, received: 90 } });
    const b = row("payment.webhook.amount_mismatch", 2, { entityType: "payment", entityId: "p1", after: { expected: 100, received: 90 } });
    const c = row("payment.exception.opened.paid_without_stock", 3, { entityType: "order", entityId: O2, after: { exceptionId: "x", paymentId: "p3", externalId: "MP-123456" } });
    const d = row("checkout_charge.orphan", 4, { entityType: "checkout_charge_observation", after: { externalId: "MP-999", externalReference: "ref" } });
    return { events: [a, b, c, d], orders: { [a.id]: { id: O1, number: "1001" }, [b.id]: { id: O1, number: "1001" }, [c.id]: { id: O2, number: "1002" } } };
  };
  it("uma linha por pedido e motivo (com a contagem), 'sem pedido ligado' quando não há, sem valores nem ids do provedor", () => {
    const { events, orders } = money();
    const e = mail("payment_anomaly", events, { orders });
    expect(e.subject).toBe("Alerta de segurança: atenção no dinheiro (pagamento ou webhook)");
    expect(e.text).toMatch(/Pedido #1001: valor do pagamento diferente do esperado \(2 ocorrências\)/);
    expect(e.text).toMatch(/Pedido #1002: pagamento aprovado sem estoque/);
    expect(e.text).toMatch(/Sem pedido ligado[^\n]*: cobrança sem pedido/);
    expect(e.text).not.toMatch(/MP-\d+|externalId|expected|received|exceptionId/);
    expectClean("dinheiro", e);
  });
  it("o botão leva ao pedido da ocorrência MAIS RECENTE que tem pedido, não ao Centro de atenção", () => {
    const { events, orders } = money();
    const e = mail("payment_anomaly", events, { orders });
    expect(e.html).toContain(`href="${BASE}/admin/pedidos/${O1}"`);
    expect(e.html).toContain("Abrir o pedido #1001");
    expect(e.html).not.toContain("/admin/atencao");
    expect(e.html + e.text).not.toMatch(/Centro de atenção/);
    // a mais recente é outra: o botão acompanha
    const outra = mail("payment_anomaly", events, { orders: { [events[2]!.id]: { id: O2, number: "1002" } } });
    expect(outra.html).toContain(`href="${BASE}/admin/pedidos/${O2}"`);
  });
  it("sem nenhum pedido identificado: o botão abre o Status da loja (onde esse caso aparece) e o texto não inventa pedido", () => {
    const e = mail("payment_anomaly", [row("checkout_charge.orphan", 1, { entityType: "checkout_charge_observation" })]);
    expect(e.html).toContain(`href="${BASE}/admin/status"`);
    expect(e.html).toContain("Abrir o Status da loja");
    expect(e.text).toMatch(/Sem pedido ligado/);
    expect(e.text).not.toMatch(/Pedido #/);
    expectClean("dinheiro sem pedido", e);
  });
  it("número ou id estranho (não é UUID, texto, vazio) nunca vira link nem 'Pedido #': tratado como sem pedido", () => {
    const x = row("payment.webhook.amount_mismatch", 1, { entityType: "payment", entityId: "p1" });
    for (const bad of [{ id: "../../admin/usuarios", number: "5" }, { id: O1, number: "5; <script>" }, { id: O1, number: "" }, { id: "", number: "7" }]) {
      const e = mail("payment_anomaly", [x], { orders: { [x.id]: bad } });
      expect(e.html + e.text, JSON.stringify(bad)).not.toMatch(/Pedido #|admin\/pedidos\/|admin\/usuarios|<script/);
      expect(e.html).toContain(`href="${BASE}/admin/status"`);
    }
  });
  it("mais de 10 grupos: lista os 10 mais recentes e diz quantas ocorrências ficaram de fora (nada some em silêncio)", () => {
    const evs = Array.from({ length: 12 }, (_, i) => row("payment.webhook.amount_mismatch", i + 1, { entityType: "payment", entityId: `p${i}` }));
    const orders = Object.fromEntries(evs.map((e, i) => [e.id, { id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, "0")}`, number: String(2000 + i) }]));
    const e = mail("payment_anomaly", evs, { orders });
    expect((e.text.match(/Pedido #\d+/g) ?? []).length).toBe(10);
    expect(e.text).toContain("Pedido #2000");
    expect(e.text).not.toContain("Pedido #2011");
    expect(e.text).toMatch(/e mais 2 ocorrências/);
  });
  it("exceção de tipo desconhecido vira 'exceção de pagamento aberta'", () => {
    expect(mail("payment_anomaly", [row("payment.exception.opened.tipo_novo", 1, { entityType: "order" })]).text).toMatch(/exceção de pagamento aberta/);
  });
});

describe("papel de usuário", () => {
  it("quem mudou, de quem, papéis de → para; nome escapado; botão para Usuários", () => {
    const e = mail("role_change", [
      row("user.roles.changed", 2, { actorType: "user", actorId: "a1", entityId: "u2", before: { roles: ["atendimento"] }, after: { roles: ["atendimento", "admin"] } }),
      row("user.created", 3, { actorType: "user", actorId: "a1", entityId: "u1", after: { name: "Ana Souza", email: "ana.cliente@exemplo.com", roles: ["estoque"] } }),
      row("user.password.reset", 4, { actorType: "user", actorId: "a1", entityId: "u1", after: { by: "a1" } })]);
    expect(e.subject).toBe("Alerta de segurança: acesso de usuário do painel mudou");
    expect(e.text).toContain("Eduardo");
    expect(e.text).toContain("atendimento → atendimento, admin");
    expect(e.text).toMatch(/criou o usuário Ana Souza.*estoque/);
    expect(e.text).toMatch(/redefiniu a senha de Ana Souza/);
    expect(e.html).toContain("Maria &lt;b&gt;Lima&lt;/b&gt;");
    expect(e.html).not.toContain("<b>Lima</b>");
    expect(e.html).toContain(`href="${BASE}/admin/usuarios"`);
    expectClean("papel", e);
  });
});

describe("dados da Empresa", () => {
  const change = (key: string, before: unknown, after: unknown, min = 1) => row("setting.updated", min, { actorType: "user", actorId: "a1", entityType: "setting", entityId: key, before: { value: before }, after: { value: after } });
  it("o destino dos alertas ('notifications.alerts_email') também é dado de Empresa: rótulo próprio e valores mascarados", () => {
    const e = mail("company_change", [change("notifications.alerts_email", "dono@exemplo.com", "outro@mail.com", 1)]);
    expect(e.text).toContain("E-mail de alertas de segurança: d***@exemplo.com → o***@mail.com");
    expect(e.text + e.html).not.toMatch(/dono@exemplo\.com|outro@mail\.com/);
  });
  it("campo, valor antigo e novo MASCARADOS, quem mudou; botão para Dados da empresa", () => {
    const e = mail("company_change", [change("store.whatsapp_number", "11911112222", "21933334444"), change("store.email", "loja@exemplo.com", "outro@dominio.com", 2), change("notifications.owner_email", "dono@exemplo.com", "invasor@mail.com", 3)]);
    expect(e.subject).toBe("Alerta de segurança: dados da empresa mudaram");
    expect(e.text).toContain("WhatsApp: (11) 9****-2222 → (21) 9****-4444");
    expect(e.text).toContain("E-mail de contato: l***@exemplo.com → o***@dominio.com");
    expect(e.text).toContain("E-mail de avisos: d***@exemplo.com → i***@mail.com");
    expect(e.text).toContain("Eduardo");
    expect(e.text).toMatch(/Se não foi você/);
    expect(e.html).toContain(`href="${BASE}/admin/empresa"`);
    expect(e.text).not.toMatch(/11911112222|21933334444|invasor@mail\.com|outro@dominio\.com|loja@exemplo\.com/);
    expectClean("empresa", e);
  });
});

describe("segundo fator", () => {
  it("o que houve, com quem, IP mascarado e horário; nunca código, segredo nem o texto cru do auditor; botão para Usuários", () => {
    const evs = [
      row("auth.mfa.locked", 1, { actorType: "user", actorId: "u1", entityId: "u1", after: { failures: 5, lockedUntil: "2026-10-15T15:15:00Z", code: "123456", secret: "SEGREDO-2FA" }, userAgent: UA }),
      row("auth.mfa.recovery_used", 2, { actorType: "user", actorId: "u1", entityId: "u1", after: { recoveryCode: "ABCD-EFGH" } }),
      row("auth.mfa.reset", 3, { actorType: "user", actorId: "a1", entityId: "u1" }),
      row("auth.mfa.reset_breakglass", 4, { actorType: "user", actorId: "a1", entityId: "a1" })];
    const e = mail("mfa", evs);
    expect(e.subject).toBe("Alerta de segurança: segundo fator (2FA) do painel");
    expect(e.text).toMatch(/Ana Souza[\s\S]*bloqueada[\s\S]*5 erros/);
    expect(e.text).toMatch(/código de recuperação usado/);
    expect(e.text).toMatch(/redefin.*por Eduardo/);
    expect(e.text).toMatch(/emergência/);
    expect(e.text).toContain("203.0.113.*");
    expect(e.html).toContain(`href="${BASE}/admin/usuarios"`);
    expect(e.text + e.html).not.toMatch(/123456|SEGREDO-2FA|ABCD-EFGH/);
    expectClean("mfa", e);
  });
});

describe("revisão do #70 — o e-mail não pode esconder a troca nem carregar texto de fora", () => {
  const change = (key: string, before: unknown, after: unknown, min = 1) => row("setting.updated", min, { actorType: "user", actorId: "a1", entityType: "setting", entityId: key, before: { value: before }, after: { value: after } });
  it("M-1: máscara IGUAL com valor DIFERENTE vira 'MUDOU' — a troca camuflada não parece 'nada mudou'", () => {
    for (const [key, a, b] of [["store.whatsapp_number", "11912345678", "11987655678"], ["store.email", "dono.loja@gmail.com", "d.golpe@gmail.com"], ["store.origin_zip", "01001-000", "01001-999"], ["store.address", "Rua das Flores 10", "Rua das Flores 99"]] as const) {
      const e = mail("company_change", [change(key, a, b)]);
      expect(e.text, key).toMatch(/MUDOU[^\n]*confira no painel/i);
    }
    const ok = mail("company_change", [change("store.whatsapp_number", "11911112222", "21933334444")]);
    expect(ok.text).not.toMatch(/MUDOU/);                              // máscaras diferentes: o próprio antes → depois já mostra
  });
  it("M-5: nome da loja, razão social e CNPJ: o valor (público) aparece antes e depois, escapado", () => {
    const e = mail("company_change", [change("store.name", "Infinity Technology", "Infinity — fale no 21 93333-4444 <b>")]);
    expect(e.text).toContain("Nome da loja: Infinity Technology → ");
    expect(e.html).toContain("&lt;b&gt;");
    expect(e.html).not.toContain("<b>");
    expectClean("nome da loja", e);
  });
  it("B-1: o domínio do e-mail digitado no login errado é texto de quem tentou entrar: só letras, números, ponto e hífen, cortado em 24", () => {
    const e = mail("login_failures", [1, 2, 3, 4, 5].map((m) => row("auth.login.failed", m, { after: { email: "x@infinity-painel-bloqueado-ligue-21933334444.com" } })));
    expect(e.text).not.toMatch(/ligue|21933334444|painel-bloqueado/);
    expect(e.text).toMatch(/x\*\*\*@infinity-painel-bloquead…/);
  });
  it("B-2: nome vindo do cadastro (quebra de linha, direção de texto, tamanho) não forja linha nem engana: uma linha, até 60 caracteres", () => {
    const bidi = String.fromCharCode(0x202e);
    const e = buildAlertEmail({ kind: "role_change", events: [row("user.roles.changed", 1, { actorType: "user", actorId: "a1", entityId: "u2", before: { roles: ["atendimento"] }, after: { roles: ["admin"] } })], total: 1, now: NOW, base: BASE,
      names: { a1: `Eduardo\n12:00 — Maria virou administradora${bidi}${"x".repeat(100)}`, u2: "Maria" }, brand: buildBrand({}, BASE) });
    expect(e.text).not.toContain(bidi);
    expect(e.text).not.toMatch(/Eduardo\n12:00/);
    expect(e.text).not.toMatch(/x{61}/);
  });
  it("M-3: lista cortada pelo teto de leitura diz '… ou mais' (nunca uma contagem exata que não é)", () => {
    const e = buildAlertEmail({ kind: "login_failures", events: [1, 2, 3, 4, 5].map((m) => row("auth.login.failed", m, { after: { email: "a@exemplo.com" } })), total: 5000, capped: true, now: NOW, base: BASE, names, brand: buildBrand({}, BASE) });
    expect(e.text).toMatch(/5\.?000 ou mais/);
  });
  it("M-6: 2FA ativado/trocado, códigos refeitos, sessão revogada, sessões encerradas; usuário desativado/ativado", () => {
    const e = mail("mfa", [row("auth.mfa.enabled", 1, { actorType: "user", actorId: "u1", entityId: "u1" }), row("auth.mfa.changed", 2, { actorType: "user", actorId: "u1", entityId: "u1" }),
      row("auth.mfa.recovery_regenerated", 3, { actorType: "user", actorId: "u1", entityId: "u1" }), row("auth.stepup.session_revoked", 4, { entityType: "admin_session", entityId: "s1", after: { userId: "u1", failures: 3 } }),
      row("auth.sessions.revoked_all", 5, { actorType: "user", actorId: "a1", entityType: "admin_session", after: { count: 4 } }), row("auth.login.second_factor_failed", 6, { entityId: "u1", after: { reason: "invalid" } })]);
    expect(e.text).toMatch(/Ana Souza[^\n]*(ativou|ligou)[^\n]*segundo fator/i);
    expect(e.text).toMatch(/Ana Souza[^\n]*(trocou|trocado)[^\n]*segundo fator/i);
    expect(e.text).toMatch(/códigos de recuperação[^\n]*(novos|refeitos|gerados)/i);
    expect(e.text).toMatch(/sessão[^\n]*(revogada|encerrada)[^\n]*(código|reautentica)/i);
    expect(e.text).toMatch(/4 sessões[^\n]*encerradas|encerradas[^\n]*4/i);
    expect(e.text).toMatch(/código do segundo fator[^\n]*errado/i);
    const r = mail("role_change", [row("user.deactivated", 1, { actorType: "user", actorId: "a1", entityId: "u1", before: { isActive: true }, after: { isActive: false } }), row("user.activated", 2, { actorType: "user", actorId: "a1", entityId: "u2", before: { isActive: false }, after: { isActive: true } })]);
    expect(r.text).toMatch(/Eduardo[^\n]*desativou[^\n]*Ana Souza/);
    expect(r.text).toMatch(/Eduardo[^\n]*reativou[^\n]*Maria/);
    expectClean("mfa novos", e);
  });
  it("B-5/B-12: a instrução de ação vem ANTES do 'só informativo' (a urgência não é diluída)", () => {
    for (const kind of ["login_failures", "new_device", "refunds", "payment_anomaly", "role_change", "company_change", "mfa"] as AlertKind[]) {
      const e = mail(kind, [row(kind === "company_change" ? "setting.updated" : "auth.login.failed", 1, { entityId: kind === "company_change" ? "store.email" : null, before: { value: "a@exemplo.com" }, after: { value: "b@exemplo.com" } })]);
      expect(e.text, kind).toMatch(/(Se não foi|Se você não reconhece|Confira o pagamento|Bloqueio por erros)[\s\S]*só informativo/);
    }
    const bg = mail("mfa", [row("auth.mfa.reset_breakglass", 1, { actorType: "system", actorId: null, entityId: "u1" })]);
    expect(bg.text).toMatch(/emergência/);
    expect(bg.text).not.toMatch(/feita por um administrador/);
  });
});

describe("agrupado", () => {
  it("mais de 10 eventos: lista os 10 mais recentes e diz quantos ficaram de fora; cobre o total", () => {
    const evs = Array.from({ length: 10 }, (_, i) => row("auth.login.failed", i + 1, { after: { email: "dono@exemplo.com" } }));
    const e = mail("login_failures", evs, { total: 25 });
    expect(e.text).toContain("25 ocorrências");
    expect(e.text).toMatch(/e mais 15/);
  });
  it("tudo escapado e só link do próprio site, com a marca da loja no rodapé", () => {
    const e = mail("role_change", [row("user.roles.changed", 1, { actorType: "user", actorId: "u2", entityId: "u2", before: { roles: ["<img src=x onerror=1>"] }, after: { roles: ["admin"] } })]);
    expect(e.html).not.toMatch(/<img src=x/);
    expect(e.html).toContain("Infinity");
    expect(e.html).toContain("prefers-color-scheme: dark");
  });
  it("rodapé SEM os contatos de Empresa, mesmo que a marca recebida os traga (R-121): o alerta de Empresa não imprime o número novo", () => {
    const brand = buildBrand({ name: "Infinity Technology", whatsappUrl: "https://wa.me/5521933334444", whatsappDigits: "21933334444", email: "contato@exemplo.com" }, BASE);
    expect(brand.whatsappUrl && brand.email, "controle: a marca de teste TEM contatos").toBeTruthy();
    for (const kind of ["login_failures", "new_device", "refunds", "payment_anomaly", "role_change", "company_change", "mfa"] as AlertKind[]) {
      const events = [row(kind === "company_change" ? "setting.updated" : "auth.login.failed", 1, { entityId: kind === "company_change" ? "store.whatsapp_number" : null,
        before: { value: "11911112222" }, after: { value: "21933334444", email: "dono@exemplo.com" } })];
      const e = buildAlertEmail({ kind, events, total: 1, now: NOW, base: BASE, names, brand });
      expect(e.html + e.text, kind).not.toMatch(/wa\.me|mailto:|21933334444|\(21\) 93333-4444|contato@exemplo\.com/);
    }
  });
  it("linha de auditoria com campos ausentes/estranhos nunca lança", () => {
    for (const kind of ["login_failures", "new_device", "refunds", "payment_anomaly", "role_change", "company_change", "mfa"] as AlertKind[]) {
      const weird = row(kind === "company_change" ? "setting.updated" : "auth.login.failed", 1, { before: "x" as never, after: 5 as never, ip: null, entityId: null, actorId: "inexistente" });
      expect(() => mail(kind, [weird]), kind).not.toThrow();
    }
  });
});
