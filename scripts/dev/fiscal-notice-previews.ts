/**
 * Prévia do AVISO AO DONO da declaração/revogação da nota fiscal à mão (S-3 do #88): monta os dois e-mails (`buildFiscalNoticeEmail`, o mesmo do envio
 * real) com dados FICTÍCIOS e grava na caixa de saída de teste; o índice em JSON alimenta `scripts/dev/email-screenshots.mjs`.
 *   EMAIL_TRANSPORT=outbox pnpm tsx scripts/dev/fiscal-notice-previews.ts <indice.json>
 * Só desenvolvimento/prévia. Nenhum endereço real: só @exemplo.com.
 */
import { writeFileSync } from "node:fs";
import { env } from "@config/env";
import { assertNotProduction } from "@/lib/runtime-guard";
import { OutboxEmailSender } from "@/integrations/email/outbox/outbox-sender";
import { buildBrand, type RenderedEmail } from "@/modules/notifications/email-layout";
import { buildFiscalNoticeEmail } from "@/modules/fiscal/fiscal-notice-email";

const [outFile] = process.argv.slice(2);
if (!outFile) { console.error("uso: tsx scripts/dev/fiscal-notice-previews.ts <indice.json>"); process.exit(1); }

const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
const brand = buildBrand({ name: "Infinity Technology", whatsappDigits: "11999990000", whatsappUrl: "https://wa.me/5511999990000", email: "contato@exemplo.com" });
const AT = new Date("2026-10-18T15:00:00Z");
const origem = { terminal: true, maquina: "servidor-loja", usuarioSistema: "deploy" };

const emails: [string, RenderedEmail][] = [
  ["01-nf-declarada", buildFiscalNoticeEmail({ kind: "declared", by: "Eduardo (dono)", origem, at: AT, base: site, brand })],
  ["02-nf-revogada", buildFiscalNoticeEmail({ kind: "revoked", by: "Eduardo (dono)", reason: "o contador pediu a NF-e automática", origem, at: new Date(AT.getTime() + 3_600_000), base: site, brand })],
];

async function main() {
  assertNotProduction("scripts/dev/fiscal-notice-previews.ts");
  const sender = new OutboxEmailSender();
  const index: { name: string; id: string | null; subject: string; text: string }[] = [];
  for (const [name, m] of emails) { const r = await sender.send({ to: "dono@exemplo.com", ...m }); index.push({ name, id: r.id, subject: m.subject, text: m.text }); }
  writeFileSync(outFile!, JSON.stringify(index, null, 2));
  console.log(`${index.length} avisos gravados na caixa de saída; índice em ${outFile}`);
}
main();
