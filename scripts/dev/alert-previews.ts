/**
 * Prévia dos ALERTAS DE SEGURANÇA ao dono: monta cada alerta (`buildAlertEmail`, o mesmo do envio real) com linhas de auditoria
 * FICTÍCIAS e grava na caixa de saída de teste; o índice em JSON alimenta `scripts/dev/email-screenshots.mjs`.
 *   EMAIL_TRANSPORT=outbox pnpm tsx scripts/dev/alert-previews.ts <indice.json>
 * Só desenvolvimento/prévia. Nenhum endereço real: só @exemplo.com; IP de documentação (203.0.113.x).
 */
import { writeFileSync } from "node:fs";
import { env } from "@config/env";
import { assertNotProduction } from "@/lib/runtime-guard";
import { OutboxEmailSender } from "@/integrations/email/outbox/outbox-sender";
import { buildBrand, type RenderedEmail } from "@/modules/notifications/email-layout";
import { buildAlertEmail } from "@/modules/security-alerts/alert-email";
import type { AlertKind, AuditRow } from "@/modules/security-alerts/alert-rules";

const [outFile] = process.argv.slice(2);
if (!outFile) { console.error("uso: tsx scripts/dev/alert-previews.ts <indice.json>"); process.exit(1); }

const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
const brand = buildBrand({ name: "Infinity Technology", whatsappDigits: "11999990000", whatsappUrl: "https://wa.me/5511999990000", email: "contato@exemplo.com" });
const NOW = new Date("2026-10-15T15:00:00Z");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const names = { u1: "Ana Souza (atendimento)", a1: "Eduardo (dono)", u2: "Maria Lima" };
let n = 0;
const row = (action: string, minAgo: number, x: Partial<AuditRow> = {}): AuditRow => ({ id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, action, actorType: "system", actorId: null,
  entityType: "user", entityId: null, before: null, after: null, ip: "203.0.113.45", userAgent: UA, createdAt: new Date(NOW.getTime() - minAgo * 60_000), ...x });
const mail = (kind: AlertKind, events: AuditRow[], total = events.length, previousDestination = false, orders?: Record<string, { id: string; number: string }>): RenderedEmail => buildAlertEmail({ kind, events, total, now: NOW, base: site, names, brand, previousDestination, orders });
// alerta de dinheiro (M-2 da revisão do #86): o número do pedido de cada ocorrência (no envio real vem de `resolveAlertOrders`)
const money = [row("payment.webhook.amount_mismatch", 1, { entityType: "payment" }), row("payment.webhook.amount_mismatch", 4, { entityType: "payment" }),
  row("payment.exception.opened.paid_without_stock", 6, { entityType: "order" }), row("payment.attach.amount_mismatch", 8, { entityType: "payment", entityId: "33333333-3333-4333-8333-333333333333" }),
  row("checkout_charge.orphan", 9, { entityType: "checkout_charge_observation" })];   // 3 estados: pedido achado (as 3 primeiras), pedido NÃO identificado (a 4ª, sem o pedido no mapa) e sem pedido ligado (a órfã)
const moneyOrders = { [money[0]!.id]: { id: "11111111-1111-4111-8111-111111111111", number: "1042" }, [money[1]!.id]: { id: "11111111-1111-4111-8111-111111111111", number: "1042" },
  [money[2]!.id]: { id: "22222222-2222-4222-8222-222222222222", number: "1038" } };
const change = (key: string, before: string, after: string, min: number) => row("setting.updated", min, { actorType: "user", actorId: "a1", entityType: "setting", entityId: key, before: { value: before }, after: { value: after } });

const emails: [string, RenderedEmail][] = [
  ["01-login-errado", mail("login_failures", [...Array.from({ length: 7 }, (_, i) => row("auth.login.failed", i + 1, { after: { email: "dono@exemplo.com" } })), row("auth.login.rate_limited", 1, { after: { email: "dono@exemplo.com", limit: "conta" } })])],
  ["02-login-novo", mail("new_device", [row("auth.login.new_device", 3, { actorType: "user", actorId: "u1", entityId: "u1", after: { method: "senha" } })])],
  ["03-estornos", mail("refunds", [150_000, 42_000, 8_900].map((c, i) => row("refund.requested", i * 7 + 2, { actorType: "user", actorId: "u1", entityType: "order", entityId: `o${i}`, after: { amountCents: c } })))],
  ["04-dinheiro", mail("payment_anomaly", money, money.length, false, moneyOrders)],
  ["05-papel-de-usuario", mail("role_change", [row("user.roles.changed", 2, { actorType: "user", actorId: "a1", entityId: "u2", before: { roles: ["atendimento"] }, after: { roles: ["atendimento", "admin"] } }),
    row("user.created", 11, { actorType: "user", actorId: "a1", entityId: "u1", after: { name: "Ana Souza", roles: ["atendimento"] } })])],
  ["06-dados-da-empresa", mail("company_change", [change("store.whatsapp_number", "11911112222", "21933334444", 1), change("store.pickup_address", "Rua das Flores, 100, Centro", "Av. Brasil, 9000, Distrito", 3),
    change("store.email", "dono.loja@gmail.com", "d.golpe@gmail.com", 2), change("store.name", "Infinity Technology", "Infinity Technology — reembolso: fale no WhatsApp", 4)])],   // máscara igual → "MUDOU"; nome da loja (M-1, M-5)
  ["07-dados-da-empresa-email-anterior", mail("company_change", [change("notifications.alerts_email", "dono@exemplo.com", "outra.pessoa@mail.com", 1)], 1, true)],
  ["09-segundo-fator", mail("mfa", [row("auth.mfa.locked", 2, { actorType: "user", actorId: "u1", entityId: "u1", after: { failures: 5 } }), row("auth.mfa.recovery_used", 6, { actorType: "user", actorId: "u1", entityId: "u1" }),
    row("auth.mfa.reset", 12, { actorType: "user", actorId: "a1", entityId: "u2" }), row("auth.mfa.enabled", 14, { actorType: "user", actorId: "u1", entityId: "u1" }),
    row("auth.sessions.revoked_all", 16, { actorType: "user", actorId: "a1", entityType: "admin_session", after: { count: 4 } })])],   // eventos novos do 2FA (M-6)
  ["08-enxurrada-agrupada", mail("login_failures", Array.from({ length: 10 }, (_, i) => row("auth.login.failed", i + 1, { after: { email: "dono@exemplo.com" } })), 412)],
];

async function main() {
  assertNotProduction("scripts/dev/alert-previews.ts");
  const sender = new OutboxEmailSender();
  const index: { name: string; id: string | null; subject: string; text: string }[] = [];
  for (const [name, m] of emails) { const r = await sender.send({ to: "dono@exemplo.com", ...m }); index.push({ name, id: r.id, subject: m.subject, text: m.text }); }
  writeFileSync(outFile!, JSON.stringify(index, null, 2));
  console.log(`${index.length} alertas gravados na caixa de saída; índice em ${outFile}`);
}
main();
