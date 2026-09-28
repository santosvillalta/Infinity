import { describe, expect, it } from "vitest";
import { maxPercentForMargin, promoUnitPrice, recommend, statusOf, validateWindow } from "../promotion-model";
import { systemCalendar } from "@config/promotions";

const now = new Date("2026-10-01T12:00:00Z");
const d = (s: string) => new Date(s);
const base = { type: "percent" as const, value: 10, startsAt: d("2026-09-01T00:00:00Z"), endsAt: d("2026-12-01T00:00:00Z"), isActive: true, publishedAt: d("2026-08-30T00:00:00Z") };

describe("26A.4 — modelo de promoção", () => {
  it("estado derivado: rascunho nunca vale; agendada/ativa/pausada/encerrada pelas datas e pela chave", () => {
    expect(statusOf({ ...base, publishedAt: null, isActive: false }, now)).toBe("draft");
    expect(statusOf({ ...base, startsAt: d("2026-10-05T00:00:00Z") }, now)).toBe("scheduled");
    expect(statusOf(base, now)).toBe("active");
    expect(statusOf({ ...base, isActive: false }, now)).toBe("paused");
    expect(statusOf({ ...base, endsAt: d("2026-09-15T00:00:00Z") }, now)).toBe("ended");
  });
  it("preço promocional = mesma conta do resolvedor (sobre o regular; fixo nunca negativo)", () => {
    expect(promoUnitPrice(4975, "percent", 20)).toBe(3980);
    expect(promoUnitPrice(4975, "fixed", 1000)).toBe(3975);
    expect(promoUnitPrice(500, "fixed", 900)).toBe(0);
  });
  it("desconto máximo que mantém a margem mínima; sem custo = desconhecido; sem espaço = 0", () => {
    // preço 100,00, custo 60,00, imposto 0, taxa 0, margem mínima 10% → preço mínimo 66,67 → até 33%
    expect(maxPercentForMargin(10000, 6000, 0, 0, 0.1)).toBe(33);
    expect(maxPercentForMargin(10000, null, 0, 0, 0.1)).toBeNull();
    expect(maxPercentForMargin(10000, 9500, 0.06, 0.05, 0.1)).toBe(0);
  });
  it("janela: valor, fim depois do início, duração máxima, fim obrigatório ao publicar, janela já vencida", () => {
    expect(validateWindow({ type: "percent", value: 95, startsAt: now, endsAt: d("2026-10-05T00:00:00Z") }, now, true).map((x) => x.field)).toEqual(["value"]);
    expect(validateWindow({ type: "percent", value: 10, startsAt: now, endsAt: d("2026-09-05T00:00:00Z") }, now, true).map((x) => x.field)).toContain("endsAt");
    expect(validateWindow({ type: "percent", value: 10, startsAt: now, endsAt: d("2027-06-01T00:00:00Z") }, now, false)[0].message).toMatch(/até 120 dias/);
    expect(validateWindow({ type: "percent", value: 10, startsAt: now, endsAt: null }, now, true)[0].message).toMatch(/Defina quando/);
    expect(validateWindow({ type: "percent", value: 10, startsAt: now, endsAt: null }, now, false)).toEqual([]);   // rascunho pode ficar sem fim
  });
  it("recomendação determinística: dados insuficientes, continuar, ajustar (margem baixa), parar (sem aumento / prejuízo)", () => {
    const b = { days: 7, viewSessions: 200, baseViewSessions: 180, units: 30, baseUnits: 20, marginRatio: 0.25, minMargin: 0.1, status: "active" as const };
    expect(recommend({ ...b, days: 2 }).code).toBe("insufficient");
    expect(recommend(b).code).toBe("continue");
    expect(recommend({ ...b, marginRatio: 0.05 }).code).toBe("adjust");
    expect(recommend({ ...b, units: 18 }).code).toBe("stop");
    expect(recommend({ ...b, marginRatio: -0.02 }).code).toBe("stop");
    expect(recommend({ ...b, status: "scheduled" }).code).toBe("watch");
  });
  it("calendário do sistema: Black Friday = última sexta de novembro; Cyber Monday = segunda seguinte; Carnaval pela Páscoa", () => {
    const c = systemCalendar(2026);
    expect(c.find((e) => e.key === "black-friday-2026")!.start).toBe("2026-11-27");
    expect(c.find((e) => e.key === "cyber-monday-2026")!.start).toBe("2026-11-30");
    expect(c.find((e) => e.key === "carnaval-2026")!.end).toBe("2026-02-17");                    // terça de Carnaval 2026
    expect(c.filter((e) => e.kind === "marketplace").every((e) => /confirme as datas oficiais/.test(e.note ?? ""))).toBe(true);
  });
});
