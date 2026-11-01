/**
 * Pedido do dono (31/10/2026): o prazo de despacho PADRÃO da loja (`shipping.default_lead_time_days`) editável no painel (Frete), com
 * 0 = despacha no mesmo dia. docs/03-funcionalidades/PRAZO_DESPACHO_PAINEL.md. Banco `_test` próprio.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, estoque, setupStore } from "./helpers/stage25";
import * as S from "@/modules/shipping/shipping-admin.service";
import { getPublicProductPage } from "@/modules/catalog/catalog.service";

let slug = "";
beforeAll(async () => {
  await truncateAll(); await setupStore();
  const p = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
  await db.product.update({ where: { id: p.id }, data: { leadTimeDays: null } });            // usa o prazo padrão da loja
  slug = p.slug;
}, 180_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("prazo de despacho padrão editável no painel", () => {
  it("o dono troca para 3 e depois para 0 (mesmo dia): a página do produto acompanha; cada troca fica na auditoria", async () => {
    await S.setDefaultDispatchDays(admin, { days: "3" });
    expect((await S.getShippingSettings(admin)).defaultDispatchDays).toBe(3);
    expect((await getPublicProductPage(slug))?.leadTimeDays).toBe(3);
    await S.setDefaultDispatchDays(admin, { days: "0" });
    expect((await S.getShippingSettings(admin)).defaultDispatchDays).toBe(0);
    expect((await getPublicProductPage(slug))?.leadTimeDays).toBeNull();                       // mesmo dia: nenhum prazo de despacho somado
    const audits = await db.auditLog.findMany({ where: { action: "setting.updated", entityId: "shipping.default_lead_time_days" }, orderBy: { createdAt: "asc" } });
    expect(audits.slice(-2).map((a) => (a.after as { value: unknown }).value)).toEqual([3, 0]);
  });

  it("valor inválido (vazio, negativo, fracionário, texto, acima de 60) é recusado e nada muda", async () => {
    await S.setDefaultDispatchDays(admin, { days: "2" });
    for (const days of ["", "-1", "1.5", "abc", "61"]) await expect(S.setDefaultDispatchDays(admin, { days }), days).rejects.toThrow();
    expect((await S.getShippingSettings(admin)).defaultDispatchDays).toBe(2);
  });

  it("B5 da revisão do #197: borda 60 e número aceitos; valor legado fora do formato aparece vazio; mensagem sem o nome técnico; rótulo provisório some", async () => {
    await db.setting.update({ where: { key: "shipping.default_lead_time_days" }, data: { value: "2 dias" as never, label: "Prazo de despacho padrão (dias úteis) — PROVISÓRIO [CONFIGURAR_PRAZO_DESPACHO]" } });
    expect((await S.getShippingSettings(admin)).defaultDispatchDays).toBeNull();
    await S.setDefaultDispatchDays(admin, { days: "60" });
    expect((await S.getShippingSettings(admin)).defaultDispatchDays).toBe(60);
    await S.setDefaultDispatchDays(admin, { days: 1 });
    expect((await S.getShippingSettings(admin)).defaultDispatchDays).toBe(1);
    expect((await db.setting.findUniqueOrThrow({ where: { key: "shipping.default_lead_time_days" } })).label).toBe("Prazo de despacho padrão (dias úteis)");
    const err = await S.setDefaultDispatchDays(admin, { days: "x" }).then(() => null, (e: Error) => e);
    expect(err?.message).toBe("Informe um número inteiro de dias úteis (0 = no mesmo dia).");
  });

  it("M2 da revisão do #197: com prazo 0, a Operação diz 'no mesmo dia' (não 'prazo não configurado')", async () => {
    const { getOperations } = await import("@/modules/insights/insights.service");
    const { orderFor, customer } = await import("./helpers/stage25");
    await S.setDefaultDispatchDays(admin, { days: "0" });
    const email = `op.${Date.now()}@exemplo.com`;
    const o = await orderFor(await customer(email), email, "paid");
    const row = (await getOperations(admin, { filtro: "todos" })).rows.find((r) => r.orderId === o.orderId)!;
    expect(row).toMatchObject({ shipDeadline: null, shipDeadlineNote: "same_day", late: false });
    await S.setDefaultDispatchDays(admin, { days: "2" });
    const row2 = (await getOperations(admin, { filtro: "todos" })).rows.find((r) => r.orderId === o.orderId)!;
    expect(row2.shipDeadline).not.toBeNull();
    expect(row2.shipDeadlineNote).toBeNull();
  });

  it("só quem pode mexer nas configurações (settings.write)", async () => {
    await expect(S.setDefaultDispatchDays(estoque, { days: "1" })).rejects.toThrow();
  });
});
