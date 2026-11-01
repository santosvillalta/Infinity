/**
 * Textos EXPLICATIVOS dos e-mails da loja (pedido do dono, 16/10/2026: "está muito seco, caso o cliente não tenha entendido
 * algo, vai ficar complicado"). Cada e-mail diz: o que aconteceu, o que acontece agora (e em quanto tempo), se o cliente precisa
 * fazer algo, onde ver o pedido e onde pedir ajuda. Frases-chave por e-mail + as travas de que NADA é inventado:
 *  - todo número do texto (minutos de reserva, dias de arrependimento, prazo de envio, prazo da compra) vem do MESMO lugar que o
 *    sistema usa (`config/`, dado do pedido) — se o config mudar, o texto muda;
 *  - nenhum link de fora do site (o endereço de rastreio dos Correios vai como TEXTO, nunca como link);
 *  - nenhum telefone/WhatsApp no corpo (só no rodapé, e nunca nos e-mails sem contatos);
 *  - cabeça de golpista (skill infinity-security-review §2.2): nenhum e-mail ensina a confiar em link ou número que um atacante
 *    possa trocar, e nenhum pede senha, código ou dado de cartão.
 * Funções puras — sem banco.
 */
import { describe, expect, it } from "vitest";
import { env } from "@config/env";
import { checkoutConfig } from "@config/checkout";
import { afterSalesConfig } from "@config/after-sales";
import { formatBRL } from "@/lib/money";
import { buildBrand, withoutContacts, type RenderedEmail } from "../email-layout";
import { RETURN_TEXT, accessCodeEmail, accountSecurityMail, afterSalesEmail, followUp, orderEmail, orderNoticeEmail, paymentReminderEmail, refundNotice, type OrderEmailKind } from "../notifications.service";
import { staffConversationEmail, supportTemplates } from "../templates";
import { quoteNoticeEmail, quoteNoticeLink } from "@/modules/quotes/quote-notice";

const SITE = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
const SUP = `${SITE}/institucional/contato`;
const brand = buildBrand({ name: "Infinity Technology", whatsappUrl: "https://wa.me/5511999990000", whatsappDigits: "11999990000", email: "contato@loja.exemplo.com" }, SITE);
const channels = { whatsappUrl: brand.whatsappUrl, supportUrl: SUP };
const account = followUp(SITE, "1042", { placedWithoutAccount: false, customer: { emailVerifiedAt: new Date() } });
const guest = followUp(SITE, "1042", { placedWithoutAccount: true, customer: { emailVerifiedAt: null } });
const order = { number: "1042", totalCents: 4975, items: [{ nameSnapshot: "Placa P39", offerLabelSnapshot: null, quantity: 2 }], follow: account,
  tracking: { code: "BR123456789", provider: "Correios", service: "SEDEX" }, etaDays: 5, dispatchDays: 2 };
const mail = (kind: OrderEmailKind, o: Partial<Parameters<typeof orderEmail>[1]> = {}, ch = channels) => orderEmail(kind, { ...order, ...o } as Parameters<typeof orderEmail>[1], ch, brand);
const links = (html: string) => [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => m[1]!);
const has = (e: RenderedEmail, ...phrases: string[]) => { for (const p of phrases) expect(e.text, p).toContain(p); };

/** Nenhum e-mail pede senha/código/cartão, manda ligar nem leva link de fora do site (WhatsApp/e-mail de Empresa só no rodapé). */
function expectSafeCopy(label: string, e: RenderedEmail) {
  for (const l of links(e.html)) expect(l.startsWith(SITE) || l.startsWith("https://wa.me/") || l.startsWith("mailto:"), `${label}: link ${l}`).toBe(true);
  expect(e.text, `${label}: pede dado sensível`).not.toMatch(/(informe|envie|mande|digite|passe)[^.]{0,40}(sua senha|dados do cart|número do cart|cvv|cpf)/i);
  expect(e.text, `${label}: manda ligar`).not.toMatch(/\bligue\b|\bligar\b|\bligação\b/i);
  expect(e.html + e.text, `${label}: lixo`).not.toMatch(/undefined|\bNaN\b|\[object|null\b/);
}

describe("pedido — cada aviso explica o que aconteceu, o que vem agora e onde pedir ajuda", () => {
  it("01 pedido recebido: falta pagar (como, por quanto tempo, o que acontece se não pagar) e o que vem depois", () => {
    const e = mail("order_placed", { follow: guest });
    has(e, "Recebemos seu pedido e separamos os itens. Assim que o pagamento for confirmado, preparamos o envio.",
      "Falta só o pagamento.", "página do Mercado Pago", "cartão ou Pix",
      `Por ${checkoutConfig.reservationTtlMinutes} minutos a partir do pedido`, "os itens voltam para a venda", "falamos com você antes de enviar",
      "você recebe um e-mail de confirmação", "com o código de rastreio", `página de Atendimento: ${SUP}`);
    expect(links(e.html)).toContain(`${SITE}/meus-pedidos`);                                    // botão do pedido; sem conta → Meus pedidos + código
    expect(e.html).toContain(">Ver pedido e pagar<");
    expect(e.text).toContain("código enviado a este e-mail");                                   // nunca link que dispense o código
    expectSafeCopy("01", e);
  });
  it("02 pagamento aprovado: o que acontece agora, prazo de envio SÓ quando existe, nada a fazer, não pagar de novo", () => {
    const e = mail("payment_approved");
    has(e, "Seu pagamento foi aprovado. Já vamos preparar o envio.", "O que acontece agora:", "separa e embala o pedido e registra o envio",
      // R-183 (B1 da revisão do #190): o MESMO prazo prometido no checkout — despacho + entrega, com o transporte como estimativa
      "Prazo informado na compra: o pedido é despachado em até 2 dias úteis depois da confirmação do pagamento, e a entrega leva até 5 dias úteis depois do envio (prazo estimado pela transportadora).",
      "outro e-mail, com o código de rastreio",
      "Você precisa fazer algo?", "Não é preciso pagar de novo.", `página de Atendimento: ${SUP}`);
    expect(e.html).toContain(">Ver pedido<");
    expect(links(e.html)).toContain(`${SITE}/minha-conta/pedidos/1042`);
    expect(mail("payment_approved", { dispatchDays: null }).text).not.toMatch(/dias? úteis/);   // sem prazo configurado (ou prazo 0 = mesmo dia, #197), nada de número inventado
    expect(mail("payment_approved", { pickup: true, etaDays: null }).text).toContain("o pedido fica pronto para retirada na loja em até 2 dias úteis");   // retirada: sem "envio"
    expectSafeCopy("02", e);
  });
  it("03 saiu para entrega: está a caminho; o que é o código de rastreio e ONDE usá-lo; prazo da compra; outro e-mail na entrega", () => {
    const e = mail("order_shipped");
    expect(e.subject).toBe("Pedido 1042 enviado: está a caminho");
    has(e, "Seu pedido foi enviado e está a caminho.", "Ele foi enviado por Correios (SEDEX).", "Código de rastreio: BR123456789",
      "O que é o código de rastreio?", "É o número que identifica o seu pacote na transportadora", "site ou no aplicativo da transportadora",
      "No caso dos Correios, o site é rastreamento.correios.com.br.", "algumas horas para aparecer", "página do pedido (botão abaixo)",
      "Prazo de entrega informado na compra: até 5 dias úteis depois do envio.",
      "Quando a nossa equipe confirmar que o pedido foi entregue, enviamos outro e-mail.", "Algum problema?", `página de Atendimento: ${SUP}`);
    expect(links(e.html).some((l) => /correios/i.test(l))).toBe(false);                          // o endereço dos Correios é TEXTO, nunca link
    expect(e.html).toContain(">Ver pedido<");
    expectSafeCopy("03", e);
  });
  it("03 (M-2 da revisão de 17/10): transportadora, serviço e código com isca de golpe NÃO entram no corpo do e-mail", () => {
    const e = mail("order_shipped", { tracking: { code: "BR123 pague a taxa: www.correios-taxa.com", provider: "Correios - taxa pendente www.correios-taxa.com", service: "pague em correios-taxa.com.br ou (11) 91234-5678" } });
    expect(e.html + e.text).not.toMatch(/taxa|correios-taxa|91234|www\.|pague/i);
    has(e, "Seu pedido foi enviado e está a caminho.", "O código de rastreio ainda não foi informado");      // nada suspeito: segue como "sem código"
    expect(e.text).not.toContain("Ele foi enviado por");
    // valores de verdade continuam aparecendo
    const ok = mail("order_shipped", { tracking: { code: "BR123456789BR", provider: "Transportadora (teste)", service: "Envio (teste)" } });
    has(ok, "Ele foi enviado por Transportadora (teste) (Envio (teste)).", "Código de rastreio: BR123456789BR");
    for (const t of [{ code: "x\ny", provider: "Correios\nPague a taxa", service: null }, { code: "http://golpe.example", provider: "Loggi\u202E", service: "(11) 91234-5678" }]) expect(mail("order_shipped", { tracking: t }).text).not.toMatch(/golpe|91234|Pague a taxa/);
  });
  it("03: outra transportadora → nome + orientação, sem site inventado; sem código → diz que ainda não foi informado; prazo 1 dia/mesmo dia", () => {
    const j = mail("order_shipped", { tracking: { code: "JD0001", provider: "Jadlog", service: "Package" } });
    has(j, "Ele foi enviado por Jadlog (Package).", "site ou no aplicativo da transportadora");
    expect(j.text).not.toContain("correios.com.br");
    const s = mail("order_shipped", { tracking: { code: "AA1BR", provider: "Transportadora X", service: "" } });
    expect(s.text).toContain("Ele foi enviado por Transportadora X.");
    expect(s.text).not.toMatch(/\(\)/);
    const n = mail("order_shipped", { tracking: null });
    has(n, "Seu pedido foi enviado e está a caminho.", "O código de rastreio ainda não foi informado.", "ele aparece na página do pedido");
    expect(n.text).not.toContain("Código de rastreio:");
    expect(mail("order_shipped", { etaDays: 1 }).text).toContain("até 1 dia útil depois do envio");
    expect(mail("order_shipped", { etaDays: 0 }).text).toContain("no mesmo dia");
    expect(mail("order_shipped", { etaDays: null }).text).not.toContain("Prazo de entrega informado");
    const xss = mail("order_shipped", { tracking: { code: "<b>X</b>", provider: "<i>Tr</i>", service: "&" } });
    expect(xss.html).not.toMatch(/<b>X<\/b>|<i>Tr<\/i>/);
  });
  it("04 entregue: só sai quando a equipe marca; o que fazer se não recebeu ou veio com problema; direito de arrependimento (7 dias, pelo site, sem conta)", () => {
    const e = mail("order_delivered", { follow: guest });
    has(e, "Seu pedido foi entregue.", "Este aviso é enviado quando a nossa equipe marca o pedido como entregue.", "Recebeu tudo certo?",
      "Não recebeu, ou veio com problema?", "Cancelamento, troca e devolução", `página de Atendimento: ${SUP}`,
      "Direito de arrependimento.", `em até ${afterSalesConfig.withdrawalDays} dias a partir do recebimento`, "art. 49",
      "vale também para quem comprou sem criar conta", "o número do pedido e o código enviado ao seu e-mail", "não envie o produto antes disso",
      "O frete de volta é por nossa conta", "quando o produto voltar à loja");
    expect(afterSalesConfig.withdrawalDays).toBe(7);
    expect(links(e.html)).toContain(`${SITE}/meus-pedidos`);
    expectSafeCopy("04", e);
  });
  it("05 cancelado (sem contatos): o que significa, nada cobrado se não pagou, estorno pelo mesmo meio com avisos e prazo do banco", () => {
    const e = mail("order_cancelled");
    has(e, "Seu pedido foi cancelado. Se houver pagamento confirmado, o estorno é feito pelo mesmo meio.", "o pedido não será enviado",
      "os itens separados voltam para a venda", "Se você ainda não tinha pagado, nada foi cobrado: não faça o pagamento deste pedido, ele foi cancelado.", "Se o pagamento já tinha sido confirmado:",
      "banco ou operadora", "Você não precisa fazer nada.", "A nossa equipe faz o estorno e a situação aparece na página do pedido.", "Ficou com alguma dúvida? Peça ajuda pela página do pedido.");
    // M-1 (revisão de 17/10): no Checkout Pro o estorno é feito no painel do Mercado Pago e NENHUM e-mail de estorno sai: não prometer
    expect(e.text).not.toMatch(/outros e-mails|outro e-mail|outro aviso|novos e-mails/i);
    // M-3: a página de Atendimento mostra o WhatsApp/e-mail de Empresa — os e-mails do R-121 não levam até ela
    expect(e.html + e.text).not.toContain("/institucional/contato");
    expect(e.html + e.text).not.toMatch(/página de Atendimento/);
    expect(e.html + e.text).not.toMatch(/wa\.me|mailto:|WhatsApp:|E-mail:/);
    expectSafeCopy("05", e);
  });
  it("06 estornado (sem contatos): o valor volta pelo mesmo meio, sem ação do cliente, prazo depende do banco, onde pedir ajuda", () => {
    const e = mail("order_refunded");
    has(e, "O estorno do seu pedido foi processado pelo mesmo meio de pagamento.", "o valor estornado volta pelo mesmo meio", "Você não precisa fazer nada.",
      "fatura do cartão ou no extrato depende do seu banco ou operadora", "Ficou com alguma dúvida? Peça ajuda pela página do pedido.");
    expect(e.html + e.text).not.toContain("/institucional/contato");
    expect(e.html + e.text).not.toMatch(/página de Atendimento/);
    expect(e.html + e.text).not.toMatch(/wa\.me|mailto:|WhatsApp:|E-mail:/);
    expectSafeCopy("06", e);
  });
});

describe("devolução, reembolso e pós-venda — próximo passo de cada etapa, sem prazo inventado", () => {
  const notice = (subject: string, body: string | string[]) => orderNoticeEmail({ number: "1042", subject, body, follow: account, brand, supportUrl: SUP });
  /** Os e-mails do R-121 (reembolso): a ajuda é a página do pedido, nunca a página de Atendimento (que mostra o WhatsApp de Empresa). */
  const refundMail = (event: "requested" | "completed") => orderNoticeEmail({ number: "1042", subject: refundNotice(event, 4975).subject, body: refundNotice(event, 4975).body, follow: account, brand: withoutContacts(brand), helpInOrder: true });
  it("reembolso iniciado / concluído", () => {
    const a = refundMail("requested");
    has(a, `Iniciamos um reembolso de ${formatBRL(4975)} pelo mesmo meio de pagamento.`, "Você não precisa fazer nada", "avisamos por e-mail quando ele for concluído", "Ficou com alguma dúvida? Peça ajuda pela página do pedido.");
    const c = refundMail("completed");
    has(c, `O reembolso de ${formatBRL(4975)} foi concluído pelo mesmo meio de pagamento.`, "fatura ou no extrato depende do seu banco ou operadora", "Se o valor não aparecer, use a ajuda da página do pedido.");
    for (const e of [a, c]) { expect(e.html + e.text).not.toContain("/institucional/contato"); expect(e.html + e.text).not.toMatch(/página de Atendimento|wa\.me|mailto:/); }
    expectSafeCopy("reembolso", a); expectSafeCopy("reembolso concluído", c);
  });
  it("devolução: autorizada, etiqueta, recebida, análise concluída", () => {
    has(notice(RETURN_TEXT.authorized.subject, RETURN_TEXT.authorized.body), "Sua devolução foi autorizada.", "O próximo passo é com você", "instruções da página do pedido", "Não envie nada antes de ler as instruções");
    has(notice(RETURN_TEXT.label_ready.subject, RETURN_TEXT.label_ready.body), "A etiqueta para enviar o produto de volta está disponível na página do pedido.", "Siga as instruções da página do pedido para embalar e postar");
    has(notice(RETURN_TEXT.received.subject, RETURN_TEXT.received.body), "Recebemos o produto devolvido.", "Você não precisa fazer nada agora.", "avisamos por e-mail quando a análise terminar");
    has(notice(RETURN_TEXT.resolved.subject, RETURN_TEXT.resolved.body), "A análise do produto devolvido foi concluída.", "O resultado está na página do pedido");
    expect(notice(RETURN_TEXT.resolved.subject, RETURN_TEXT.resolved.body).text).not.toMatch(/outro aviso|outros e-mails|Se houver reembolso/i);   // M-1: o e-mail de reembolso nem sempre existe (Checkout Pro)
    for (const [k, v] of Object.entries(RETURN_TEXT)) expectSafeCopy(`devolução ${k}`, notice(v.subject, v.body));
  });
  it("pós-venda: a cada mudança chega um e-mail; não precisa fazer nada agora; onde pedir ajuda", () => {
    const e = afterSalesEmail({ number: "1042", tipo: "Cancelamento", label: "Solicitação recebida", hint: "Em breve ela entra em análise.", steps: ["Próximo passo: aguarde."], follow: account, brand, supportUrl: SUP });
    has(e, "Solicitar não altera o pedido sozinho", "Você recebe um e-mail a cada mudança nesta solicitação", "pelo botão abaixo", `página de Atendimento: ${SUP}`);
    expectSafeCopy("pós-venda", e);
  });
});

describe("orçamento, atendimento e lembrete", () => {
  it("orçamento: o que fazer, validade, nada é cobrado ao aprovar, onde pedir ajuda", () => {
    const e = quoteNoticeEmail({ number: "7", validUntil: new Date("2026-10-20T02:59:00.000Z"), updated: false, link: quoteNoticeLink(SITE, "7"), storeName: "Infinity Technology", brand, supportUrl: SUP });
    has(e, "Ele vale até 19/10/2026.", "Nada é cobrado ao aprovar", "o pagamento é feito no pedido, pela página do Mercado Pago, onde você vê o total antes de pagar", `página de Atendimento: ${SUP}`, "Se você não pediu este orçamento, ignore este e-mail.");
    expect(e.html + e.text).not.toMatch(/R\$|\d+,\d{2}/);
    expectSafeCopy("orçamento", e);
  });
  it("atendimento: recebido (nada a fazer, como complementar), resposta (o texto fica na conta), resolvido (como reabrir) — nenhum prazo prometido", () => {
    const ctx = { number: "42", category: "delivery", orderNumber: "108", link: `${SITE}/minha-conta/suporte/42`, brand };
    const c = supportTemplates.support_case_created(ctx), r = supportTemplates.support_reply({ ...ctx, resolved: false }), v = supportTemplates.support_case_resolved(ctx);
    has(c, "Você não precisa fazer nada agora.", "mesma conversa, pela sua conta");
    has(r, "Por segurança, o texto da resposta não vai por e-mail: ele fica na sua conta.");
    has(v, "Se o problema voltar", "reaberto");
    for (const e of [c, r, v]) { expect(e.text).not.toMatch(/em até \d|horas|dias úteis|prazo de resposta/i); expectSafeCopy("atendimento", e); }
  });
  it("Falar com o cliente (#62): no layout da marca, por que recebeu, o que fazer, sem contatos, só link do site, texto da mensagem nunca vai", () => {
    const semContatos = buildBrand({ name: "Infinity Technology" }, SITE);
    // parte 2: a conversa da solicitação de pós-venda (cancelamento/devolução) segue as mesmas regras
    for (const [kind, afterSalesType] of [["quote", undefined], ["order", undefined], ["after_sales", "cancel"], ["after_sales", "return"]] as const) for (const viaCode of [false, true]) {
      const e = staffConversationEmail({ kind, number: "9", link: `${SITE}/minha-conta/suporte/3`, viaCode, afterSalesType, brand: semContatos });
      if (afterSalesType) has(e, `a sua solicitação de ${afterSalesType === "cancel" ? "cancelamento" : "devolução"} do pedido nº 9`);
      expect(e.html, "layout da marca").toContain("#ff3355");
      has(e, "Por que você recebeu este e-mail?", "Por segurança, a mensagem não vai neste e-mail", "Se você não esperava esta mensagem", "acesse o site digitando o endereço", "A Infinity nunca pede sua senha nem dados de cartão por e-mail");
      if (viaCode) has(e, "a página pede um código que enviamos para este e-mail");
      // M-1 da revisão do PR #79: a conversa da solicitação é o canal natural do estorno — o e-mail diz o que a Infinity NÃO faz nele
      if (afterSalesType) has(e, "nunca cobra taxa nem pede Pix, depósito ou dados bancários para estornar", "o estorno volta pelo mesmo meio de pagamento da compra");
      else expect(e.text, "só a variante da pós-venda fala de estorno").not.toMatch(/estorn|Pix/i);
      expect(e.html + e.text).not.toMatch(/wa\.me|mailto:|WhatsApp:|E-mail:/);
      expectSafeCopy("staff", e);
    }
  });
  it("lembrete de pagamento: o que acontece se o prazo passar (mesma regra do pedido recebido)", () => {
    const e = paymentReminderEmail({ number: "31", name: "Maria", endsAt: new Date("2026-10-16T17:35:00Z"), inAccount: true, site: SITE, brand });
    has(e, "Seus itens estão separados até 14:35 (horário de Brasília).", "Se esse horário passar sem o pagamento, os itens voltam para a venda", "falamos com você antes de enviar", "Se você já pagou, não pague de novo");
    expectSafeCopy("lembrete", e);
  });
});

describe("códigos de acesso e segurança da conta — dizem para que serve, não pedem nada e orientam contra golpe", () => {
  it("código de acesso: para que serve, onde digitar, validade, 'não compartilhe', ajuda pelo site", () => {
    for (const [purpose, what] of [["login", "Com ele você entra na sua conta"], ["order_lookup", "Com ele você vê o pedido 77, sem criar conta"], ["quote_access", "Com ele você vê o orçamento 77"], ["quote_list", "Com ele você vê os seus orçamentos"], ["google_login", "Como ele não é do Gmail, a Infinity confere que você ainda recebe mensagens nele"]] as const) {
      const e = accessCodeEmail("482913", purpose, 15, "77");
      has(e, what, "Digite o código na página onde você o pediu.", "Ele vale por 15 minutos e só pode ser usado uma vez.", "Não compartilhe este código com ninguém", "a equipe da Infinity nunca pede o seu código",
        "Se você não pediu este código, ignore este e-mail", `página de Atendimento: ${SUP}`);
      expect(e.subject).not.toContain("482913");
      expect(/\b(\d{6})\b/.exec(e.text)![1]).toBe("482913");                                      // os testes E2E leem o código assim
      expect(e.html + e.text).not.toMatch(/wa\.me|mailto:|WhatsApp:/);                           // sem contatos (envio fora da resposta: não lê o banco)
      expectSafeCopy(`código ${purpose}`, e);
    }
  });
  it("segurança da conta: o que fazer em cada caso e o que a Infinity nunca pede", () => {
    has(accountSecurityMail({ kind: "verify_email", code: "111222", minutes: 30 }, SITE), "Depois de confirmar, sua conta fica ativa e você acompanha seus pedidos por ela.", "Não compartilhe este código", `página de Atendimento: ${SUP}`);
    has(accountSecurityMail({ kind: "password_reset", code: "333444", minutes: 30 }, SITE), "Escolha uma senha que você não usa em outros sites.", "A Infinity nunca pede a sua senha por e-mail, WhatsApp ou telefone.", "Não compartilhe este código");
    has(accountSecurityMail({ kind: "signup_existing" }, SITE), "Se foi você mesmo que tentou, não precisa fazer nada", `página de Atendimento: ${SUP}`);
    has(accountSecurityMail({ kind: "password_changed" }, SITE), "Se foi você, não precisa fazer nada.", "A Infinity nunca pede a sua senha por e-mail, WhatsApp ou telefone.");
    // M-1 do Google (LOGIN_GOOGLE.md §10): a 1ª entrada pelo Google numa conta que já existia — o caminho do "não fui eu"
    has(accountSecurityMail({ kind: "google_linked" }, SITE), "pela primeira vez com \"Entrar com o Google\"", "troque a senha da sua conta Google e a do seu e-mail", `crie uma senha nova na Infinity em ${SITE}/esqueci-minha-senha`, "encerra todas as sessões abertas", "se o seu e-mail não for do Gmail, mandamos um código para ele a cada entrada", "A Infinity nunca pede a sua senha por e-mail, WhatsApp ou telefone.", `página de Atendimento: ${SUP}`);
    for (const m of [{ kind: "verify_email", code: "111222", minutes: 30 }, { kind: "password_reset", code: "333444", minutes: 30 }, { kind: "signup_existing" }, { kind: "password_changed" }, { kind: "google_linked" }] as const) {
      const e = accountSecurityMail(m, SITE);
      expect(e.html + e.text).not.toMatch(/wa\.me|mailto:|WhatsApp:/);
      expectSafeCopy(`segurança ${m.kind}`, e);
    }
  });
});

describe("LGPD, PR-L3 — e-mails de 'Seus dados e privacidade' (R-08 §15)", () => {
  const cancel = `${SITE}/conta/cancelar-exclusao?t=token-de-exemplo-com-tamanho-de-verdade-aqui`;
  const revert = `${SITE}/conta/nao-fui-eu?t=token-de-exemplo-com-tamanho-de-verdade-aqui`;
  const cases: [Parameters<typeof accountSecurityMail>[0], string[]][] = [
    [{ kind: "account_delete", code: "482913", minutes: 10 }, ["confirmar o pedido de exclusão", "daqui a 7 dias", "esqueci-minha-senha", "Não compartilhe este código", "nunca o repasse"]],
    [{ kind: "email_change_current", code: "482913", minutes: 10, target: "n***@exemplo.com" }, ["para n***@exemplo.com", "Se não foi você, ignore este código: sem ele, o e-mail não muda.", "troque a senha agora", "nunca o repasse"]],
    [{ kind: "email_change_new", code: "482913", minutes: 10, target: "n***@exemplo.com" }, ["confirmar que este e-mail é seu", "nada muda sem o código"]],
    [{ kind: "email_change_taken" }, ["já é usado na loja. Nada mudou.", `${SITE}/entrar`]],
    [{ kind: "email_changed_old", target: "n***@exemplo.com", url: revert, until: "30/10/2026" }, ["foi trocado para n***@exemplo.com", "até 30/10/2026", `Não fui eu: ${revert}`, "não crie conta nem faça compra com este e-mail"]],
    [{ kind: "email_changed_new" }, ["este passa a ser o e-mail da sua conta", "entrava com o Google usando o e-mail antigo"]],
    [{ kind: "email_change_reverted" }, ["Desfizemos a troca", "a senha foi apagada", "esqueci-minha-senha"]],
    [{ kind: "deletion_requested", date: "30/10/2026", url: cancel }, ["marcada para 30/10/2026", `Cancelar a exclusão: ${cancel}`, "até o fim do 5º ano", "com o nome, o CPF/CNPJ e o endereço da compra"]],
    [{ kind: "deletion_done" }, ["foi concluída", "até o fim do 5º ano", "começa vazia"]],
    [{ kind: "deletion_blocked" }, ["a exclusão não foi feita. Nada foi apagado.", "Minha conta → Privacidade"]],
    [{ kind: "data_exported" }, ["acabou de ser baixado", "esqueci-minha-senha"]],
    // revisão do #103 (6362086644)
    [{ kind: "data_export", code: "482913", minutes: 10 }, ["baixar o arquivo com os seus dados", "o CPF/CNPJ só com o final", "pedido pelo atendimento", "nunca o repasse"]],
    [{ kind: "deletion_cancelled" }, ["foi cancelada: nada será apagado", "esqueci-minha-senha"]],
    [{ kind: "email_change_reverted_new" }, ["foi desfeita pelo dono do e-mail anterior", "Este endereço não é mais o da conta"]],
  ];
  it("cada um diz o que aconteceu e o que fazer; o código fica fora do assunto; o link é do próprio site; sem contatos de Empresa", () => {
    for (const [m, phrases] of cases) {
      const e = accountSecurityMail(m, SITE);
      has(e, ...phrases, `página de Atendimento: ${SUP}`);
      if ("code" in m) { expect(e.subject).not.toContain(m.code); expect(/\b(\d{6})\b/.exec(e.text)![1]).toBe(m.code); }
      for (const href of links(e.html)) expect(href.startsWith(SITE), `${m.kind}: ${href}`).toBe(true);
      expect(e.html + e.text).not.toMatch(/wa\.me|mailto:|WhatsApp:/);
      expectSafeCopy(`privacidade ${m.kind}`, e);
    }
  });
});
