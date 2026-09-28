/** Etapa 25.2 — regras puras do rastreio: normalização, dedupe, texto público, link externo seguro, fixture determinística. */
import { describe, expect, it } from "vitest";
import { normalizeEvents, publicTrackingText } from "../tracking.service";
import { safeTrackingUrl, setLogisticsProvidersForTests } from "../logistics.registry";
import { FixtureLogisticsProvider } from "@/integrations/shipping/fixture/fixture-logistics";
import { MelhorEnvioLogistics } from "@/integrations/shipping/melhorenvio/melhorenvio-logistics";

const at = (iso: string) => new Date(iso);

describe("25.2 — normalização de eventos", () => {
  it("ordena por data real, descarta inválido/futuro distante, gera dedupe estável (id do provider ou impressão digital)", () => {
    const now = at("2026-09-26T12:00:00Z");
    const out = normalizeEvents([
      { status: "in_transit", occurredAt: at("2026-09-25T10:00:00Z"), description: "Em trânsito", location: "CD" },
      { status: "posted", occurredAt: at("2026-09-24T10:00:00Z"), providerEventId: "p-1" },
      { status: "delivered", occurredAt: at("2026-10-30T10:00:00Z") },                       // futuro distante → fora
      { status: "voou" as never, occurredAt: at("2026-09-25T11:00:00Z") },                     // status desconhecido → fora
      { status: "info", occurredAt: new Date("inválida") },                                  // data inválida → fora
    ], now);
    expect(out.map((e) => e.status)).toEqual(["posted", "in_transit"]);
    expect(out[0].dedupeKey).toBe("id:p-1");
    expect(out[1].dedupeKey).toMatch(/^fp:[0-9a-f]{40}$/);
    const again = normalizeEvents([{ status: "in_transit", occurredAt: at("2026-09-25T10:00:00Z"), description: "Em trânsito", location: "CD" }], now);
    expect(again[0].dedupeKey).toBe(out[1].dedupeKey);                                       // mesma impressão → deduplica no banco
  });
  it("texto público: sem marcação, controle nem URL; limitado", () => {
    expect(publicTrackingText("<b>Objeto</b>\u0007 em http://x.y/z trânsito", 200)).toBe("b Objeto /b em trânsito");
    expect(publicTrackingText("   ", 10)).toBeNull();
    expect(publicTrackingText("a".repeat(300), 200)).toHaveLength(200);
  });
});

describe("25.2 — link externo seguro", () => {
  it("só HTTPS e host permitido (config ou declarado pelo PRÓPRIO provider); o resto vira null", () => {
    setLogisticsProvidersForTests([new FixtureLogisticsProvider(), new MelhorEnvioLogistics()]);
    try {
      expect(safeTrackingUrl("https://rastreio.example.com/rastreio/X1", "fixture")).toBe("https://rastreio.example.com/rastreio/X1");
      expect(safeTrackingUrl("http://rastreio.example.com/x", "fixture")).toBeNull();            // sem TLS
      expect(safeTrackingUrl("https://evil.example.org/x", "fixture")).toBeNull();                // host fora da lista
      expect(safeTrackingUrl("https://rastreio.example.com/x", "melhorenvio")).toBeNull();        // host de OUTRO provider
      expect(safeTrackingUrl("https://user:pw@rastreio.example.com/x", "fixture")).toBeNull();
      expect(safeTrackingUrl("javascript:alert(1)", "fixture")).toBeNull();
      expect(safeTrackingUrl(null, "fixture")).toBeNull();
    } finally { setLogisticsProvidersForTests(null); }
  });
});

describe("25.2 — capacidades e fixture", () => {
  it("Melhor Envio declara que NÃO rastreia nem gera etiqueta reversa (integração real pendente) — não finge", () => {
    const me: import("@/modules/shipping/ports/logistics-provider").LogisticsProvider = new MelhorEnvioLogistics();
    expect(me.capabilities).toEqual({ track: false, reverseLabel: false });
    expect(me.track).toBeUndefined(); expect(me.createReturnLabel).toBeUndefined();
  });
  it("fixture é determinística pelo código e marcada como fixture", async () => {
    const fx = new FixtureLogisticsProvider(); const s = new AbortController().signal;
    expect(fx.isFixture).toBe(true);
    const r1 = await fx.track({ trackingCode: "TESTE1ENTREGUEBR", postedAt: at("2026-09-20T12:00:00Z") }, s);
    const r2 = await fx.track({ trackingCode: "TESTE1ENTREGUEBR", postedAt: at("2026-09-20T12:00:00Z") }, s);
    expect(r1).toEqual(r2);
    expect(r1.ok && r1.events.map((e) => e.status)).toEqual(["posted", "in_transit", "out_for_delivery", "delivered"]);
    expect(await fx.track({ trackingCode: "XFALHAX" }, s)).toEqual({ ok: false, error: "unavailable" });
    const l1 = await fx.createReturnLabel({ returnCaseId: "r", idempotencyKey: "k1", orderNumber: "9", items: [] });
    const l2 = await fx.createReturnLabel({ returnCaseId: "r", idempotencyKey: "k1", orderNumber: "9", items: [] });
    expect(l1.ok && l2.ok && l1.trackingCode === l2.trackingCode).toBe(true);                // mesma chave → mesma etiqueta
    expect(l1.ok && l1.label?.body.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
