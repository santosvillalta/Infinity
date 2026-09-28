/**
 * Provider logístico de TESTE (Etapa 25) — NÃO é integração real. Só existe fora de produção
 * (`LOGISTICS_PROVIDER_MODE=fixture`; o registro recusa em `isProductionRuntime`). Determinístico pelo código de rastreio,
 * para prévia/E2E repetíveis:
 *   contém "FALHA"     → erro `unavailable` (provider fora do ar)
 *   contém "LENTO"     → não responde (o serviço corta pelo timeout)
 *   contém "NAOEXISTE" → `not_found`
 *   demais             → postado + em trânsito; "SAIU" acrescenta saiu para entrega; "ENTREGUE" acrescenta entregue;
 *                        "LINK" devolve link HTTPS num host reservado para exemplos (example.com).
 * Horários derivados de `postedAt` (dado do próprio envio) — nada de relógio real, nada de cidade inventada.
 */
import { createHash } from "node:crypto";
import type { LogisticsProvider, ReturnLabelInput, ReturnLabelResult, TrackingRef, TrackingResult, NormalizedTrackingEvent } from "@/modules/shipping/ports/logistics-provider";

const MIN = 60_000;
const FIXTURE_HOST = "rastreio.example.com";

/** PDF mínimo válido (1 página, texto fixo) — etiqueta de TESTE, sem valor. */
function testLabelPdf(title: string): Buffer {
  const text = title.replace(/[()\\]/g, "");
  const stream = `BT /F1 14 Tf 40 760 Td (ETIQUETA DE TESTE - SEM VALOR) Tj 0 -24 Td (${text}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n"; const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(body.length); body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(t); reject(new Error("aborted")); }, { once: true });
});

export class FixtureLogisticsProvider implements LogisticsProvider {
  id = "fixture";
  displayName = "Transportadora de teste (fixture)";
  capabilities = { track: true, reverseLabel: true };
  isFixture = true;
  trackingUrlHosts = [FIXTURE_HOST] as const;
  isConfigured() { return true; }

  async track(ref: TrackingRef, signal: AbortSignal): Promise<TrackingResult> {
    const code = ref.trackingCode.toUpperCase();
    if (code.includes("LENTO")) { await wait(120_000, signal); return { ok: false, error: "timeout" }; }
    if (code.includes("FALHA")) return { ok: false, error: "unavailable" };
    if (code.includes("NAOEXISTE")) return { ok: false, error: "not_found" };
    // minutos após a postagem (estáveis entre chamadas e nunca "no futuro distante", mesmo sincronizando logo após postar)
    const base = ref.postedAt ?? new Date("2026-09-20T12:00:00Z");
    const ev = (status: NormalizedTrackingEvent["status"], plusMin: number, description: string, n: number): NormalizedTrackingEvent =>
      ({ status, occurredAt: new Date(base.getTime() + plusMin * MIN), description: `${description} (teste)`, location: "Centro de distribuição (teste)", providerEventId: `fx-${code}-${n}` });
    const events = [ev("posted", 0, "Objeto postado", 1), ev("in_transit", 10, "Objeto em trânsito", 2)];
    if (code.includes("SAIU") || code.includes("ENTREGUE")) events.push(ev("out_for_delivery", 20, "Objeto saiu para entrega", 3));
    if (code.includes("ENTREGUE")) events.push(ev("delivered", 30, "Objeto entregue", 4));
    return { ok: true, events, trackingUrl: code.includes("LINK") ? `https://${FIXTURE_HOST}/rastreio/${encodeURIComponent(code)}` : null };
  }

  async createReturnLabel(input: ReturnLabelInput): Promise<ReturnLabelResult> {
    const h = createHash("sha256").update(input.idempotencyKey).digest("hex").slice(0, 6).toUpperCase();   // mesma chave → mesma etiqueta
    const trackingCode = `REVTESTE${h}BR`;
    return { ok: true, externalId: `fx-rev-${h}`, trackingCode, serviceName: "Logística reversa (teste)",
      label: { body: testLabelPdf(`Pedido ${input.orderNumber} - ${trackingCode}`), contentType: "application/pdf" }, trackingUrl: null, expiresAt: null };
  }
}
