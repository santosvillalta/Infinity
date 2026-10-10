# SHIM da reprodução da 5ª revisão no SHA 4988802 (colunas da 20261014 não existem nele):
#  (a) helper antigo ganha APENAS o ponto de pausa de teste, no mesmo lugar do novo (depois de ler a obrigação);
#  (b) leituras de colunas novas (versão/retenção) viram constantes NULL/'0' — asserções que dependem delas falham por
#      INCOMPATIBILIDADE DE SCHEMA e não são contadas como reprodução.
p='src/modules/payments/payments.service.ts'; s=open(p).read()
s=s.replace('''export async function completePaymentRefundEffects(paymentId: string, source: string, justChanged = false) {''','''let refundEffectsBarrier: ((stage: "effects_read") => Promise<void>) | null = null;
export function setRefundEffectsBarrierForTests(fn: typeof refundEffectsBarrier) { refundEffectsBarrier = fn; }
export async function completePaymentRefundEffects(paymentId: string, source: string, justChanged = false) {''')
s=s.replace('''  if (!p) return { done: false };
  if (p.status === "refunded" || p.status === "chargeback") {''','''  if (!p) return { done: false };
  await refundEffectsBarrier?.("effects_read");
  if (p.status === "refunded" || p.status === "chargeback") {''')
open(p,'w').write(s)
for p in ['tests/db/r38-review5.test.ts','tests/db/r38-review5-upgrade.test.ts','tests/db/r38-review4.test.ts']:
    s=open(p).read()
    s=s.replace("refund_effects_version::text AS v","'0'::text AS v").replace("refund_effects_hold AS hold","NULL::text AS hold")
    s=s.replace("UPDATE payments SET refund_effects_due_at = NULL, refund_effects_hold = NULL WHERE","UPDATE payments SET refund_effects_due_at = NULL WHERE")
    s=s.replace("UPDATE payments SET refund_effects_version = refund_effects_version + 1, refund_effects_due_at = now() WHERE","UPDATE payments SET refund_effects_due_at = now() WHERE")
    open(p,'w').write(s)
