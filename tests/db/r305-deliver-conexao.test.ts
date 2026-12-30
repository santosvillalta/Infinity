/**
 * r305 B1: em `deliver`, só a TRAVA da fila vira "pulado" (a linha segue vencida e entra na próxima rodada). Falta de conexão com o banco no meio
 * do envio NÃO pode virar "pulado": a rodada terminaria como se estivesse tudo certo (1 enviado, 2 pulados) sem acusar o problema. Tem de subir
 * como antes (a tarefa acusa erro e a linha, que já foi reservada, volta quando vencer).
 * Banco `_test`; a queda de conexão é simulada no ponto da reserva da linha.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { deliver } from "@/modules/notifications/deliveries.service";

const MIN = 60_000;
let n = 0;
async function queued() {
  const d = await db.notificationDelivery.create({ data: { eventKey: `r305:${++n}:${Date.now()}`, template: "support_case_created", entityType: "support_case", entityId: "00000000-0000-4000-8000-000000000305", channel: "email", nextAttemptAt: new Date(Date.now() - MIN) } });
  return d.id;
}
const err = (message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), extra);

describe("r305 B1 — deliver: só a trava vira 'pulado'", () => {
  beforeAll(async () => { await truncateAll(); });
  afterEach(() => { vi.restoreAllMocks(); });

  for (const e of [err("timeout exceeded when trying to connect"), err("Connection terminated unexpectedly"), err("x", { code: "P1001" }), err("x", { code: "P1017" }), err("the database system is not currently accepting connections")]) {
    it(`falta de conexão (${e.message}) sobe como antes; a rodada não termina como sucesso`, async () => {
      const id = await queued();
      vi.spyOn(db, "$transaction").mockRejectedValueOnce(e);
      await expect(deliver(id)).rejects.toThrow(e.message);
    });
  }
  for (const e of [err("canceling statement due to lock timeout", { meta: { code: "55P03" } }), err("deadlock detected", { meta: { code: "40P01" } }), err("x", { code: "P2034" }), err("Timed out fetching a new connection from the connection pool", { code: "P2024" })]) {
    it(`trava (${e.message}) vira 'skipped': a linha segue vencida`, async () => {
      const id = await queued();
      vi.spyOn(db, "$transaction").mockRejectedValueOnce(e);
      await expect(deliver(id)).resolves.toBe("skipped");
      const r = await db.notificationDelivery.findUniqueOrThrow({ where: { id } });
      expect(r.attempts).toBe(0); expect(r.status).not.toBe("sent");
    });
  }
});
