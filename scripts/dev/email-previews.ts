/**
 * Prévia de TODOS os e-mails da loja: monta cada um com dados FICTÍCIOS pelos mesmos construtores (e as mesmas frases/rótulos de
 * `config/`) dos envios reais e grava na caixa de saída de teste (`storage/dev-outbox`), de onde `/dev/caixa-de-saida/<id>`
 * mostra o HTML como o cliente vê. Grava o índice (ordem, nome, id, assunto, texto) em JSON no arquivo dado —
 * `scripts/dev/email-screenshots.mjs` fotografa a partir dele. A numeração/nomes seguem a pasta de capturas do dono.
 *   EMAIL_TRANSPORT=outbox pnpm tsx scripts/dev/email-previews.ts <indice.json>
 * Só desenvolvimento/prévia (a caixa de saída recusa produção). Nenhum endereço real: só @exemplo.com.
 */
import { writeFileSync } from "node:fs";
import { env } from "@config/env";
import { STATUS_PUBLIC, TYPE_LABEL } from "@config/after-sales";
import { assertNotProduction } from "@/lib/runtime-guard";
import { OutboxEmailSender } from "@/integrations/email/outbox/outbox-sender";
import { afterSalesNextStep } from "@/modules/after-sales/after-sales-model";
import { buildBrand, withoutContacts, type RenderedEmail } from "@/modules/notifications/email-layout";
import { RETURN_TEXT, accessCodeEmail, accountSecurityMail, afterSalesEmail, followUp, orderEmail, orderNoticeEmail, paymentReminderEmail, refundNotice, type OrderEmailKind, type ReturnEmailEvent } from "@/modules/notifications/notifications.service";
import { staffConversationEmail, supportTemplates } from "@/modules/notifications/templates";
import { privacyOwnerNoticeEmail } from "@/modules/notifications/owner-notices";
import { quoteNoticeEmail, quoteNoticeLink } from "@/modules/quotes/quote-notice";

const [outFile] = process.argv.slice(2);
if (!outFile) { console.error("uso: tsx scripts/dev/email-previews.ts <indice.json>"); process.exit(1); }

const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
// contatos de Empresa FICTÍCIOS (no painel real vêm de Configurações → Empresa)
const brand = buildBrand({ name: "Infinity Technology", whatsappDigits: "11999990000", whatsappUrl: "https://wa.me/5511999990000", email: "contato@exemplo.com" });
const bare = buildBrand({ name: "Infinity Technology" });                             // loja sem WhatsApp nem e-mail cadastrados
const channels = { whatsappUrl: brand.whatsappUrl, supportUrl: `${site}/institucional/contato` };

const support = `${site}/institucional/contato`;
// dados que o envio real lê do pedido: prazo de despacho (produto/loja) e prazo escolhido na compra
const o2 = { number: "2", totalCents: 37175, dispatchDays: 2, etaDays: 4, items: [
  { nameSnapshot: "Receiving card DH7508", offerLabelSnapshot: "Unidade", quantity: 1 },
  { nameSnapshot: "Pixel/lâmpada LED P3.9 outdoor", offerLabelSnapshot: "100 unidades", quantity: 3 }] };
const o3 = { number: "3", totalCents: 37435, items: [{ nameSnapshot: "Pixel/lâmpada LED P3.9 outdoor", offerLabelSnapshot: "1.000 unidades", quantity: 1 }], tracking: { code: "TESTE2414B2BR", provider: "Correios", service: "SEDEX" }, etaDays: 4 };
const account = (n: string) => followUp(site, n, { placedWithoutAccount: false, customer: { emailVerifiedAt: new Date() } });
const guest = (n: string) => followUp(site, n, { placedWithoutAccount: true, customer: { emailVerifiedAt: null } });
const ctx = { number: "1", category: "delivery", orderNumber: "2", link: `${site}/minha-conta/suporte/1`, brand };
const quote = { validUntil: new Date("2026-10-19T02:59:00.000Z"), link: quoteNoticeLink(site, "2"), storeName: brand.name, brand, supportUrl: support };      // vale até 18/10/2026
const order = (kind: OrderEmailKind, o: Omit<Parameters<typeof orderEmail>[1], "follow">, follow = account(o.number)) => orderEmail(kind, { ...o, follow }, channels, brand);
const ret = (event: ReturnEmailEvent) => orderNoticeEmail({ number: "18", subject: RETURN_TEXT[event].subject, body: RETURN_TEXT[event].body, follow: account("18"), brand, supportUrl: support });
// reembolso: sem os contatos de Empresa (R-121) — o mesmo que `sendRefundEmail` faz
const refund = (event: "requested" | "completed") => { const t = refundNotice(event, 4975); return orderNoticeEmail({ number: "25", subject: t.subject, body: t.body, follow: account("25"), brand: withoutContacts(brand), helpInOrder: true }); };   // R-121: a ajuda dos e-mails de reembolso é a página do pedido (M-3 da revisão de 17/10)
const reminder = (inAccount: boolean) => paymentReminderEmail({ number: "31", name: "Maria Souza", endsAt: new Date("2026-10-16T17:35:00Z"), inAccount, site, brand });
const afterSales = (n: string, status: keyof typeof STATUS_PUBLIC): RenderedEmail => {
  const s = STATUS_PUBLIC[status]; const ns = afterSalesNextStep("cancel", { whatsappUrl: null, email: null, supportUrl: `${site}/institucional/contato` }, true, false);
  return afterSalesEmail({ number: n, tipo: TYPE_LABEL.cancel, label: s.label, hint: s.hint, steps: status === "open" ? [ns.next] : [], follow: account(n), brand, supportUrl: support });
};

// códigos de acesso e e-mails de segurança da conta saem SEM os contatos de Empresa (o envio é fora da resposta e não lê configurações)
const emails: [string, RenderedEmail][] = [
  ["01-pedido-recebido", order("order_placed", o2, guest("2"))], ["02-pagamento-aprovado", order("payment_approved", o2)], ["03-pedido-enviado", order("order_shipped", o3)],
  ["04-pedido-entregue", order("order_delivered", o2, guest("2"))], ["05-pedido-cancelado", order("order_cancelled", o2)], ["06-pedido-estornado", order("order_refunded", o2)],
  ["07-codigo-entrar", accessCodeEmail("482913", "login", 10, undefined)],
  ["08-codigo-consultar-pedido", accessCodeEmail("482913", "order_lookup", 10, "2")],
  ["09-codigo-orcamento", accessCodeEmail("482913", "quote_access", 10, "1234")],
  ["10-confirmar-email", accountSecurityMail({ kind: "verify_email", code: "123456", minutes: 15 }, site)],
  ["11-redefinir-senha", accountSecurityMail({ kind: "password_reset", code: "654321", minutes: 15 }, site)],
  ["12-ja-tem-conta", accountSecurityMail({ kind: "signup_existing" }, site)],
  ["13-senha-alterada", accountSecurityMail({ kind: "password_changed" }, site)],
  ["14-posvenda-open", afterSales("12", "open")], ["15-posvenda-approved", afterSales("17", "approved")],
  ["16-devolucao-authorized", ret("authorized")], ["17-devolucao-label_ready", ret("label_ready")], ["18-devolucao-received", ret("received")], ["19-devolucao-resolved", ret("resolved")],
  ["20-reembolso-requested", refund("requested")], ["21-reembolso-completed", refund("completed")],
  ["22-orcamento-pronto", quoteNoticeEmail({ number: "2", updated: false, ...quote })], ["23-orcamento-atualizado", quoteNoticeEmail({ number: "2", updated: true, ...quote })],
  ["24-atendimento-recebido", supportTemplates.support_case_created(ctx)], ["25-atendimento-resposta", supportTemplates.support_reply({ ...ctx, resolved: false })], ["26-atendimento-resolvido", supportTemplates.support_case_resolved(ctx)],
  ["27-extra-sem-contatos", orderEmail("order_placed", o2, { whatsappUrl: null, supportUrl: channels.supportUrl }, bare)],
  ["28-lembrete-pagamento", reminder(true)], ["29-lembrete-pagamento-visitante", reminder(false)],
  // "Falar com o cliente" (#62): e-mail iniciado pela equipe — sem contatos de Empresa, sem o texto da mensagem
  ["30-falar-com-cliente-orcamento", staffConversationEmail({ kind: "quote", number: "2", link: `${site}/orcamento?numero=2`, viaCode: true, brand: bare })],
  ["31-falar-com-cliente-pedido", staffConversationEmail({ kind: "order", number: "2", link: `${site}/minha-conta/suporte/1`, viaCode: false, brand: bare })],
  // parte 2: a conversa da solicitação de pós-venda (cancelamento ou devolução do pedido)
  ["32-falar-com-cliente-cancelamento", staffConversationEmail({ kind: "after_sales", afterSalesType: "cancel", number: "2", link: `${site}/meus-pedidos?numero=2`, viaCode: true, brand: bare })],
  ["33-falar-com-cliente-devolucao", staffConversationEmail({ kind: "after_sales", afterSalesType: "return", number: "2", link: `${site}/minha-conta/suporte/1`, viaCode: false, brand: bare })],
  // M-1 do "Entrar com o Google" (LOGIN_GOOGLE.md §10): código para conta existente fora do Gmail e o aviso da 1ª entrada
  ["34-codigo-entrar-com-google", accessCodeEmail("482913", "google_login", 10, undefined)],
  ["35-conta-acessada-com-google", accountSecurityMail({ kind: "google_linked" }, site)],
  // LGPD, PR-L3 (R-08 §15): "Seus dados e privacidade" em Minha conta (40 em diante: o PR do Google M-1 usa 34 e 35)
  ["40-codigo-excluir-conta", accountSecurityMail({ kind: "account_delete", code: "482913", minutes: 10 }, site)],
  ["41-exclusao-recebida", accountSecurityMail({ kind: "deletion_requested", date: "30/10/2026", url: `${site}/conta/cancelar-exclusao?t=exemplo-de-token-do-link-de-cancelar-a-exclusao` }, site)],
  ["42-exclusao-concluida", accountSecurityMail({ kind: "deletion_done" }, site)],
  ["43-exclusao-bloqueada", accountSecurityMail({ kind: "deletion_blocked" }, site)],
  ["44-troca-email-codigo-atual", accountSecurityMail({ kind: "email_change_current", code: "482913", minutes: 10, target: "n***@exemplo.com" }, site)],
  ["45-troca-email-codigo-novo", accountSecurityMail({ kind: "email_change_new", code: "654321", minutes: 10, target: "n***@exemplo.com" }, site)],
  ["46-troca-email-ja-usado", accountSecurityMail({ kind: "email_change_taken" }, site)],
  ["47-email-trocado-aviso-antigo", accountSecurityMail({ kind: "email_changed_old", target: "n***@exemplo.com", url: `${site}/conta/nao-fui-eu?t=exemplo-de-token-do-link-nao-fui-eu-aqui`, until: "30/10/2026" }, site)],
  ["48-email-trocado-novo", accountSecurityMail({ kind: "email_changed_new" }, site)],
  ["49-troca-desfeita", accountSecurityMail({ kind: "email_change_reverted" }, site)],
  ["50-dados-baixados", accountSecurityMail({ kind: "data_exported" }, site)],
  ["51-dono-exclusao-bloqueada", privacyOwnerNoticeEmail("deletion_blocked", bare)],
  ["52-dono-troca-contestada", privacyOwnerNoticeEmail("email_change_contested", bare)],
  // revisão do #103 (6362086644)
  ["53-codigo-baixar-dados", accountSecurityMail({ kind: "data_export", code: "482913", minutes: 10 }, site)],
  ["54-exclusao-cancelada", accountSecurityMail({ kind: "deletion_cancelled" }, site)],
  ["55-troca-desfeita-aviso-novo", accountSecurityMail({ kind: "email_change_reverted_new" }, site)],
  ["56-dono-troca-desfeita", privacyOwnerNoticeEmail("email_change_reverted", bare)],
  // revisão do delta do #103 (6366557509)
  ["57-dono-exclusao-segura-troca", privacyOwnerNoticeEmail("deletion_held", bare)],
];

async function main() {
  assertNotProduction("scripts/dev/email-previews.ts");              // guarda padrão dos scripts de demonstração (teste/E2E; banco `*_test`) — mesmo sem tocar no banco
  const sender = new OutboxEmailSender();
  const index: { name: string; id: string | null; subject: string; text: string }[] = [];
  for (const [name, m] of emails) {
    const r = await sender.send({ to: "cliente@exemplo.com", ...m });
    index.push({ name, id: r.id, subject: m.subject, text: m.text });
  }
  writeFileSync(outFile!, JSON.stringify(index, null, 2));
  console.log(`${index.length} e-mails gravados na caixa de saída; índice em ${outFile}`);
}
main();
