/**
 * Catálogo de TODOS os e-mails da loja (docs/03-funcionalidades/EMAILS_IDENTIDADE_VISUAL.md): cada um usa o layout da marca,
 * tem versão texto, mantém as frases de antes (não muda o que cada e-mail diz), não leva dado novo e não escapa nada.
 * Funções puras e remetente falso — sem banco. O mesmo caminho dos envios reais (`sendOrderEmail` etc. só acrescentam
 * leitura do banco, idempotência e auditoria).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "@config/env";
import { formatBRL } from "@/lib/money";
import { buildBrand, type RenderedEmail } from "../email-layout";
import { accessCodeEmail, accountSecurityMail, afterSalesEmail, followUp, orderEmail, orderNoticeEmail, sendAccessCodeEmail, sendAccountSecurityEmail, setEmailSenderForTests,
  type OrderEmailKind } from "../notifications.service";
import { supportTemplates } from "../templates";
import { fiscalNotice } from "@/lib/fiscal-notice";
import { quoteNoticeEmail, quoteNoticeLink } from "@/modules/quotes/quote-notice";
import type { EmailMessage, EmailSender } from "../ports/email-sender";

// Empresa fixa (sem banco): os envios reais leem o contato da loja pelo mesmo módulo que a loja usa
const contactReads = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/modules/settings/store-contact", () => ({ storeContact: async () => { contactReads.n += 1; return { name: "Infinity Technology", whatsappDigits: "11999990000", whatsappUrl: "https://wa.me/5511999990000", email: "contato@loja.exemplo.com", legalName: null, cnpj: null, address: null }; } }));

const SITE = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
const brand = buildBrand({ name: "Infinity Technology", whatsappUrl: "https://wa.me/5511999990000", whatsappDigits: "11999990000", email: "contato@loja.exemplo.com" }, SITE);
const channels = { whatsappUrl: "https://wa.me/5511999990000", supportUrl: `${SITE}/institucional/contato` };
const order = { number: "1042", totalCents: 4975, items: [{ nameSnapshot: "Placa <P39>", offerLabelSnapshot: "Kit & cabo", quantity: 2 }, { nameSnapshot: "Fonte 5V", offerLabelSnapshot: null, quantity: 1 }], tracking: { code: "BR123456789", provider: "correios" } };
const links = (html: string) => [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => m[1]!);

/** O que TODO e-mail da loja precisa ter. */
function expectBranded(label: string, e: RenderedEmail, contacts = true) {
  expect(e.subject, label).toBeTruthy();
  for (const c of ["#ff3355", "#1fe07a", "#2d6bff"]) expect(e.html, `${label} faixa RGB`).toContain(c);
  expect(e.html, `${label} nome da marca`).toContain("Infinity");
  expect(e.html, `${label} modo escuro`).toContain("prefers-color-scheme: dark");
  expect(e.html, `${label} 600 px`).toContain("max-width:600px");
  if (contacts) expect(e.html, `${label} contatos de Empresa`).toContain("https://wa.me/5511999990000");
  expect(e.html, `${label} sem script`).not.toMatch(/<script|<link|@import/i);
  expect(e.text.length, `${label} versão texto`).toBeGreaterThan(30);
  expect(e.text, `${label} texto sem tag do layout`).not.toMatch(/<\/?(p|div|table|td|tr|a|span|strong|h1|img|br|html|body|style)\b/i);
  expect(e.text, `${label} texto sem entidade`).not.toMatch(/&amp;|&lt;|&gt;|&quot;|&#39;/);
  expect(e.html + e.text, `${label} sem lixo`).not.toMatch(/undefined|\bNaN\b|\[object/);
  // todo link do e-mail é do site, do WhatsApp/e-mail da loja ou vazio de risco
  for (const l of links(e.html)) expect(l.startsWith(SITE) || l.startsWith("https://wa.me/") || l.startsWith("mailto:"), `${label} link ${l}`).toBe(true);
}

describe("pedido: os seis avisos", () => {
  const KINDS: [OrderEmailKind, string, string][] = [
    ["order_placed", "Pedido 1042 recebido", "Recebemos seu pedido e separamos os itens. Assim que o pagamento for confirmado, preparamos o envio."],
    ["payment_approved", "Pagamento do pedido 1042 aprovado", "Seu pagamento foi aprovado. Já vamos preparar o envio."],
    ["order_shipped", "Pedido 1042 enviado: está a caminho", "Seu pedido foi enviado e está a caminho."],   // textos explicativos (16/10): o assunto e a frase mudaram de propósito
    ["order_delivered", "Pedido 1042 entregue", "Seu pedido foi entregue. Este aviso é enviado quando a nossa equipe marca o pedido como entregue."],
    ["order_cancelled", "Pedido 1042 cancelado", "Seu pedido foi cancelado. Se houver pagamento confirmado, o estorno é feito pelo mesmo meio."],
    ["order_refunded", "Pedido 1042 estornado", "O estorno do seu pedido foi processado pelo mesmo meio de pagamento."],
  ];
  for (const [kind, subject, intro] of KINDS) {
    it(`${kind}: layout da marca; frase de antes; itens em tabela escapada; total`, () => {
      const e = orderEmail(kind, order, channels, brand);
      expectBranded(kind, e, kind !== "order_refunded" && kind !== "order_cancelled");   // estorno e cancelamento: sem WhatsApp/e-mail de Empresa (R-121)
      expect(e.subject).toBe(subject);
      expect(e.text).toContain(intro);
      expect(e.html).toContain("Placa &lt;P39&gt;");                       // nome de produto escapado (antes ia cru)
      expect(e.html).toContain("Kit &amp; cabo");
      expect(e.html).not.toContain("<P39>");
      expect(e.text).toContain("2× Placa <P39> (Kit & cabo)");
      expect(e.text).toContain("1× Fonte 5V");
      expect(e.text).toContain(`Total: ${formatBRL(4975)}`);
      expect(e.html).toContain(formatBRL(4975));
      expect(/Nota fiscal/.test(e.text)).toBe(kind === "order_placed");     // só o "recebido" leva a linha fiscal
      expect(e.html + e.text).not.toMatch(/custo|margem|tarifa|cost/i);     // nada interno
    });
  }
  it("R-121 (decisão do dono, 16/10; N-8 da revisão): 'Pedido N estornado' e 'Pedido N cancelado' (que fala do estorno) NÃO levam o WhatsApp nem o e-mail de Empresa, nem com os contatos na marca; os outros avisos levam", () => {
    const contacts = /wa\.me|mailto:|WhatsApp:|E-mail:|contato@loja|99999-0000/;
    for (const kind of ["order_refunded", "order_cancelled"] as const) {
      const e = orderEmail(kind, order, channels, brand);
      expect(e.html + e.text, kind).not.toMatch(contacts);
      expect(e.html, kind).toContain("#ff3355");                             // o layout sai igual: só os contatos somem
      expect(e.text, kind).toContain("Infinity Technology");
      const semMarca = orderEmail(kind, order, channels);                     // caminho sem marca explícita: o canal dos parâmetros também não entra
      expect(semMarca.html + semMarca.text, kind).not.toMatch(contacts);
    }
    for (const k of ["order_placed", "payment_approved", "order_shipped", "order_delivered"] as const) expect(orderEmail(k, order, channels, brand).text, k).toContain("WhatsApp: https://wa.me/5511999990000");
  });
  it("pedido recebido: nota fiscal sob pedido com os dois caminhos, links válidos", () => {
    const e = orderEmail("order_placed", order, channels, brand);
    expect(links(e.html)).toEqual(expect.arrayContaining(["https://wa.me/5511999990000", channels.supportUrl]));
    expect(e.text).toContain("Nota fiscal: emitimos quando você solicitar. Precisa? Peça pelo WhatsApp (https://wa.me/5511999990000) ou na página de Atendimento");
    expect(e.text).toContain(fiscalNotice.text(channels));                  // as MESMAS palavras do texto único da loja (sem cópia que desvie)
    const semWa = orderEmail("order_placed", order, { whatsappUrl: null, supportUrl: channels.supportUrl }, brand);
    expect(semWa.text).toContain(fiscalNotice.text({ whatsappUrl: null, supportUrl: channels.supportUrl }));
  });
  it("R-183: pedido recebido repete o prazo do checkout — despacho + entrega; sem despacho, nenhuma linha de prazo", () => {
    expect(orderEmail("order_placed", { ...order, dispatchDays: 15, etaDays: 3 }, channels, brand).text)
      .toContain("Prazo: o pedido é despachado em até 15 dias úteis depois da confirmação do pagamento, e a entrega leva até 3 dias úteis depois do envio (prazo estimado pela transportadora).");
    expect(orderEmail("order_placed", { ...order, dispatchDays: 1, etaDays: null }, channels, brand).text)
      .toContain("Prazo: o pedido é despachado em até 1 dia útil depois da confirmação do pagamento.");
    expect(orderEmail("order_placed", { ...order, dispatchDays: null, etaDays: 3 }, channels, brand).text).not.toContain("Prazo:");
    // M1 da revisão do #190: retirada — a palavra do checkout, sem "despacho" nem "envio"
    const retirada = orderEmail("order_placed", { ...order, dispatchDays: 15, etaDays: null, pickup: true }, channels, brand).text;
    expect(retirada).toContain("Prazo: o pedido fica pronto para retirada na loja em até 15 dias úteis depois da confirmação do pagamento.");
    // B1: o "pagamento aprovado" repete o MESMO prazo (despacho + entrega), não só o despacho
    expect(orderEmail("payment_approved", { ...order, dispatchDays: 15, etaDays: 3 }, channels, brand).text)
      .toContain("Prazo informado na compra: o pedido é despachado em até 15 dias úteis depois da confirmação do pagamento, e a entrega leva até 3 dias úteis depois do envio (prazo estimado pela transportadora).");
    expect(orderEmail("payment_approved", { ...order, dispatchDays: 15, etaDays: null, pickup: true }, channels, brand).text).not.toMatch(/despachado|envio é feito/);
  });
  it("sem rastreio no enviado: diz que o código ainda não foi informado (e não inventa um)", () => {
    const e = orderEmail("order_shipped", { ...order, tracking: null }, channels, brand).text;
    expect(e).toContain("Seu pedido foi enviado e está a caminho.");
    expect(e).toContain("O código de rastreio ainda não foi informado.");
  });
});

describe("código de acesso e segurança da conta", () => {
  const captured: EmailMessage[] = [];
  const fake: EmailSender = { id: "fake", isConfigured: () => true, send: async (m) => { captured.push(m); return { id: "x" }; } };
  beforeEach(() => { captured.length = 0; contactReads.n = 0; setEmailSenderForTests(fake); });
  afterEach(() => setEmailSenderForTests(null));

  for (const [purpose, what] of [["login", "entrar na sua conta Infinity"], ["order_lookup", "consultar o pedido 77"], ["quote_access", "consultar o orçamento 77"], ["quote_list", "ver seus orçamentos na Infinity"]] as const) {
    it(`código (${purpose}): frases de antes, código em destaque, FORA do assunto`, async () => {
      const e = accessCodeEmail("482913", purpose, 15, "77", brand);
      expectBranded(purpose, e);
      expect(e.subject).toBe("Seu código de acesso à Infinity");
      expect(e.subject).not.toContain("482913");
      expect(e.text).toContain(`Seu código para ${what}:`);
      expect(e.text).toContain("482913");
      expect(e.text).toContain("Ele vale por 15 minutos e só pode ser usado uma vez.");
      expect(e.text).toContain("Se você não pediu este código, ignore este e-mail.");
      expect(e.html).toContain("482913");
      expect(/\b(\d{6})\b/.exec(e.text)![1]).toBe("482913");                // os testes E2E leem o código assim da caixa de saída
      // o envio é FORA da resposta (`void sendAccessCodeEmail` em customer-auth.service): precisa chamar o remetente NA MESMA volta,
      // sem ler configurações (banco) antes — senão o e-mail some da conta dos testes que leem o código logo após a emissão e o
      // tempo do envio passa a depender das configurações
      const p = sendAccessCodeEmail("ana@exemplo.com", "482913", purpose, 15, "77");
      expect(captured).toHaveLength(1);
      expect(await p).toBe(true);
      expect(contactReads.n).toBe(0);
      expect(captured[0]!.subject).not.toContain("482913");
      expect(captured[0]!.html).toContain("prefers-color-scheme: dark");   // o envio real usa o mesmo layout (sem contatos de Empresa: ver acima)
      expect(captured[0]!.html + captured[0]!.text).not.toMatch(/wa\.me|mailto:|WhatsApp:/);
    });
  }

  const SECURITY: [Parameters<typeof accountSecurityMail>[0], string, string[]][] = [
    [{ kind: "verify_email", code: "111222", minutes: 30 }, "Confirme seu e-mail na Infinity", ["Use este código para confirmar seu e-mail e ativar sua conta:", "111222", "Ele vale por 30 minutos e só pode ser usado uma vez.", "Se não foi você, ignore este e-mail — nada muda sem o código."]],
    [{ kind: "password_reset", code: "333444", minutes: 30 }, "Redefinição de senha na Infinity", ["Use este código para criar uma nova senha:", "333444", `${SITE}/redefinir-senha`, "Ao redefinir, todas as sessões abertas são encerradas.", "sua senha continua a mesma."]],
    [{ kind: "signup_existing" }, "Você já tem conta na Infinity", ["Alguém tentou criar uma conta na Infinity com este e-mail, mas ele já tem conta.", `Para entrar: ${SITE}/entrar`, `Esqueceu a senha? ${SITE}/esqueci-minha-senha`]],
    [{ kind: "password_changed" }, "Sua senha da Infinity foi alterada", ["A senha da sua conta Infinity acabou de ser alterada.", `redefina agora: ${SITE}/esqueci-minha-senha`, "e fale com o nosso atendimento",
      `Atendimento: ${SITE}/institucional/contato`]],        // revisão do #68 (B-5): a vítima de tomada de conta recebe um caminho de ajuda (link fixo do site, sem ler o banco)
    [{ kind: "google_linked" }, "Sua conta da Infinity foi acessada com o Google", ["acessada pela primeira vez com \"Entrar com o Google\"", `${SITE}/esqueci-minha-senha`, "fale com o nosso atendimento"]],   // M-1 do Google (23/10)
  ];
  for (const [m, subject, phrases] of SECURITY) {
    it(`segurança (${m.kind}): layout da marca, assunto e frases de antes`, async () => {
      const e = accountSecurityMail(m, SITE, brand);
      expectBranded(m.kind, e);
      expect(e.subject).toBe(subject);
      for (const p of phrases) expect(e.text, p).toContain(p);
      if ("code" in m) expect(e.subject).not.toContain(m.code);
      const p = sendAccountSecurityEmail("ana@exemplo.com", m);        // fora da resposta, como o código de acesso: mesma volta, sem ler configurações
      expect(captured).toHaveLength(1);
      expect(await p).toBe(true);
      expect(contactReads.n).toBe(0);
      expect(captured.at(-1)!.subject).toBe(subject);
      expect(captured.at(-1)!.html).toContain("#1fe07a");
      expect(captured.at(-1)!.html + captured.at(-1)!.text).not.toMatch(/wa\.me|mailto:|WhatsApp:/);
    });
  }
});

describe("orçamento pronto/atualizado (B-10)", () => {
  const validUntil = new Date("2026-10-20T02:59:00.000Z");
  for (const updated of [false, true]) {
    it(updated ? "atualizado" : "pronto", () => {
      const e = quoteNoticeEmail({ number: "1234", validUntil, updated, link: quoteNoticeLink(SITE, "1234"), storeName: "Infinity Technology", brand });
      expectBranded("quote", e);
      expect(e.subject).toBe(updated ? "Seu orçamento 1234 foi atualizado" : "Seu orçamento 1234 está pronto");
      expect(e.text).toContain("Ele vale até 19/10/2026.");
      expect(e.text).toContain(quoteNoticeLink(SITE, "1234"));
      expect(links(e.html)).toContain(quoteNoticeLink(SITE, "1234"));
      expect(e.html + e.text).not.toMatch(/R\$|\d+,\d{2}/);                // nenhum valor, como antes
    });
  }
});

describe("pós-venda, devolução e reembolso", () => {
  const guest = followUp(SITE, "1042", { placedWithoutAccount: true, customer: { emailVerifiedAt: null } });
  const inAcc = followUp(SITE, "1042", { placedWithoutAccount: false, customer: { emailVerifiedAt: new Date() } });
  it("acompanhar: conta → página do pedido na conta; sem conta → Meus pedidos com número e código (R-87), em botão; texto igual ao de antes", () => {
    expect(inAcc).toEqual({ label: "Acompanhar pedido", href: `${SITE}/minha-conta/pedidos/1042`, textLine: `Acompanhe em ${SITE}/minha-conta/pedidos/1042` });
    expect(guest.href).toBe(`${SITE}/meus-pedidos`);
    expect(guest.hint).toBe("Acompanhe com o número do pedido (1042) e um código enviado a este e-mail.");
    expect(guest.textLine).toBe(`Acompanhe em ${SITE}/meus-pedidos com o número do pedido (1042) e um código enviado a este e-mail.`);
  });
  it("pós-venda (cancelamento/devolução): layout da marca, situação em destaque, passos e botão", () => {
    const e = afterSalesEmail({ number: "1042", tipo: "Devolução", label: "Recebemos sua solicitação", hint: "A equipe vai analisar.", steps: ["Próximo passo: aguarde.", "Envie fotos pelo WhatsApp."], follow: inAcc, brand });
    expectBranded("after-sales", e);
    expect(e.text).toContain("Pedido 1042 — devolução");
    expect(e.text).toContain("Recebemos sua solicitação. A equipe vai analisar.");
    expect(e.text).toContain("Próximo passo: aguarde.");
    expect(e.text).toContain("Solicitar não altera o pedido sozinho: nada é cancelado, estornado ou devolvido sem a análise da nossa equipe.");
    expect(e.text).toContain(`Acompanhe em ${SITE}/minha-conta/pedidos/1042`);
    expect(links(e.html)).toContain(`${SITE}/minha-conta/pedidos/1042`);
  });
  it("devolução/reembolso (sendOnce): assunto 'Pedido N: …', frase, acompanhar", () => {
    const e = orderNoticeEmail({ number: "1042", subject: "reembolso iniciado", body: "Iniciamos um reembolso de R$ 49,75 pelo mesmo meio de pagamento. Avisamos quando for concluído.", follow: guest, brand });
    expectBranded("refund", e);                                              // `orderNoticeEmail` com a marca que recebe; quem tira os contatos é `sendRefundEmail`
    expect(e.subject).toBe("Pedido 1042: reembolso iniciado");
    expect(e.text).toContain("Iniciamos um reembolso de R$ 49,75 pelo mesmo meio de pagamento. Avisamos quando for concluído.");
    expect(e.text).toContain(`Acompanhe em ${SITE}/meus-pedidos com o número do pedido (1042)`);
    expect(links(e.html)).toContain(`${SITE}/meus-pedidos`);
  });
});

describe("atendimento", () => {
  const ctx = { number: "42", category: "delivery", orderNumber: "108", link: `${SITE}/minha-conta/suporte/42`, brand };
  it("três avisos: layout da marca, rodapé do atendimento de antes, botão para o atendimento", () => {
    for (const [name, e] of [["criado", supportTemplates.support_case_created(ctx)], ["resposta", supportTemplates.support_reply({ ...ctx, resolved: true })], ["resolvido", supportTemplates.support_case_resolved(ctx)]] as const) {
      expectBranded(name, e);
      expect(e.text, name).toContain("Infinity Technology — este é um aviso automático sobre o seu atendimento. Para responder, use a sua conta no site.");
      expect(links(e.html), name).toContain(ctx.link);
    }
    expect(supportTemplates.support_reply({ ...ctx, resolved: false }).subject).toBe("Nova resposta no atendimento #42");
  });
});
