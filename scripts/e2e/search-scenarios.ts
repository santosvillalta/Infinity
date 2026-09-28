/**
 * CENÁRIOS FICTÍCIOS de comportamento de busca (24B.2.5) — só para bancos `_test` (teste de integração e prévia).
 * Eventos marcados com meta.fx = 1. Sessões aleatórias, sem PII. Nunca rodar contra desenvolvimento/produção.
 *  1. "receiver": 100 sessões sem resultado → 70 reformulam para "placa receptora" → 50 clicam (MRV208N/DH7508) → 12 carrinho → 4 compras
 *     (a busca v2 já entende "receiver" — fuzzy com "receiving" — então o detector NÃO sugere nada: "já resolvido")
 *  1b. "cartão rx": gíria que a busca não entende → 60 sessões sem resultado → 40 reformulam e clicam → candidato forte
 *  2. "xpto": 3 sessões sem resultado (amostra pequena: NÃO pode virar insight)
 *  3. CTR da busca no CELULAR despenca na última semana; computador estável (amostra suficiente)
 *  4. "controladora": 20 sessões → 12 reformulam e clicam numa placa receptora (é nome de OUTRA categoria → hipótese, não sinônimo)
 *  5. "processadora vx600": 25 sessões sem resultado, ninguém acha alternativa (possível oportunidade)
 *  6. envenenamento: 1 sessão com 500 buscas "banana" + 30 sessões de robô → nada pode ser aprendido
 *  7. "cabo flat": 25 sessões com resultado e 1 clique (poucos cliques)
 */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";

const DAY = 86_400_000;
type Ev = { eventId: string; type: string; origin: string; occurredAt: Date; sessionId: string; productId?: string | null; channel: string; device: string; source: string; isBot: boolean; meta?: object };

export async function seedSearchScenarios(db: PrismaClient, ids: { mrv208: string; dh7508: string; pixel: string }, now = new Date()) {
  const evs: Ev[] = [];
  const at = (daysAgo: number, minute = 0) => new Date(now.getTime() - daysAgo * DAY + minute * 60_000);
  const ev = (type: string, sid: string, when: Date, device: string, meta: object, productId: string | null = null, isBot = false) =>
    evs.push({ eventId: `fx:${randomUUID()}`, type, origin: ["search_submitted", "search_result_clicked", "search_suggestion_clicked"].includes(type) ? "browser" : "server", occurredAt: when, sessionId: sid, productId, channel: "site", device, source: "direct", isBot, meta: { ...meta, fx: 1 } });
  const search = (sid: string, when: Date, device: string, q: string, n: number, isBot = false) => { const sc = randomUUID(); ev("search_submitted", sid, when, device, { sc, q, n, eng: "v2", v: "v2.0", ms: 8 }, null, isBot); if (n === 0) ev("search_zero_result", sid, when, device, { sc, q }, null, isBot); return sc; };
  const click = (sid: string, when: Date, device: string, sc: string, q: string, pid: string) => ev("search_result_clicked", sid, when, device, { sc, q, rank: 1 }, pid);

  // 1. receiver
  for (let i = 0; i < 100; i++) {
    const sid = randomUUID(); const d = 2 + (i % 10); const t0 = at(d, i);
    const sc0 = search(sid, t0, "tablet", "receiver", 0);
    if (i < 70) {
      const t1 = new Date(t0.getTime() + 40_000);
      const sc1 = search(sid, t1, "tablet", "placa receptora", 4);
      ev("search_reformulated", sid, t1, "tablet", { sc: sc1, from: "receiver", to: "placa receptora", fromSc: sc0, fromZero: 1, toResults: 4 });
      if (i < 50) {
        const pid = i % 5 < 3 ? ids.mrv208 : ids.dh7508; const t2 = new Date(t1.getTime() + 30_000);
        click(sid, t2, "tablet", sc1, "placa receptora", pid);
        if (i < 12) ev("add_to_cart", sid, new Date(t2.getTime() + 120_000), "tablet", {}, pid);
        if (i < 4) ev("purchase_completed", sid, new Date(t2.getTime() + 900_000), "tablet", {}, pid);
      }
    }
  }
  // 1b. "cartão rx" (gíria que a busca NÃO entende): 60 sessões sem resultado → 40 reformulam e clicam → 8 carrinho → 2 compras
  for (let i = 0; i < 60; i++) {
    const sid = randomUUID(); const t0 = at(2 + (i % 8), i);
    const sc0 = search(sid, t0, "tablet", "cartao rx", 0);
    if (i < 40) {
      const t1 = new Date(t0.getTime() + 35_000); const sc1 = search(sid, t1, "tablet", "placa receptora", 4);
      ev("search_reformulated", sid, t1, "tablet", { sc: sc1, from: "cartao rx", to: "placa receptora", fromSc: sc0, fromZero: 1, toResults: 4 });
      const pid = i % 8 < 5 ? ids.mrv208 : ids.dh7508; const t2 = new Date(t1.getTime() + 25_000);
      click(sid, t2, "tablet", sc1, "placa receptora", pid);
      if (i < 8) ev("add_to_cart", sid, new Date(t2.getTime() + 90_000), "tablet", {}, pid);
      if (i < 2) ev("purchase_completed", sid, new Date(t2.getTime() + 600_000), "tablet", {}, pid);
    }
  }
  // 2. xpto
  for (let i = 0; i < 3; i++) search(randomUUID(), at(3 + i, i), "desktop", "xpto", 0);
  // 3. CTR no celular: base (8–35 dias) 50% nos dois; última semana: celular 5%, computador 50%
  for (let i = 0; i < 240; i++) {
    const recent = i >= 120; const mobile = i % 2 === 0;
    const sid = randomUUID(); const t = recent ? at(1 + (i % 6), i) : at(9 + (i % 25), i);
    const sc = search(sid, t, mobile ? "mobile" : "desktop", "pixel p3.9", 3);
    const clicks = recent && mobile ? i % 20 === 0 : i % 4 < 2;
    if (clicks) click(sid, new Date(t.getTime() + 20_000), mobile ? "mobile" : "desktop", sc, "pixel p3.9", ids.pixel);
  }
  // 4. controladora
  for (let i = 0; i < 20; i++) {
    const sid = randomUUID(); const t0 = at(2 + (i % 5), i);
    const sc0 = search(sid, t0, "tablet", "controladora", 0);
    if (i < 12) {
      const t1 = new Date(t0.getTime() + 30_000); const sc1 = search(sid, t1, "tablet", "placa receptora", 4);
      ev("search_reformulated", sid, t1, "tablet", { sc: sc1, from: "controladora", to: "placa receptora", fromSc: sc0, fromZero: 1, toResults: 4 });
      click(sid, new Date(t1.getTime() + 20_000), "tablet", sc1, "placa receptora", ids.mrv208);
    }
  }
  // 5. oportunidade
  for (let i = 0; i < 25; i++) search(randomUUID(), at(2 + (i % 8), i), "tablet", "processadora vx600", 0);
  // 6. envenenamento
  const bad = randomUUID();
  for (let i = 0; i < 500; i++) search(bad, at(1 + (i % 5), i), "desktop", "banana", 0);
  for (let i = 0; i < 30; i++) search(randomUUID(), at(1 + (i % 5), i), "desktop", "banana", 0, true);
  // 7. poucos cliques
  for (let i = 0; i < 25; i++) { const sid = randomUUID(); const t = at(2 + (i % 9), i); const sc = search(sid, t, "tablet", "cabo flat", 2); if (i === 0) click(sid, new Date(t.getTime() + 10_000), "tablet", sc, "cabo flat", ids.pixel); }

  for (let k = 0; k < evs.length; k += 1000) await db.analyticsEvent.createMany({ data: evs.slice(k, k + 1000) as never, skipDuplicates: true });
  return { events: evs.length };
}
