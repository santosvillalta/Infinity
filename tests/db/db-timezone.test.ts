/**
 * A-6 (homologação local) — banco com `TimeZone` diferente de UTC. As colunas são `timestamp` SEM fuso, lidas como UTC; o
 * `now()` do banco usa o fuso da SESSÃO. Prova: com o padrão do banco em America/Sao_Paulo, um cliente NOVO da aplicação
 * (`@/lib/db`) trabalha em UTC e o `now()` do banco coincide com o relógio da aplicação; o readiness confere o fuso efetivo.
 * Altera só o padrão do banco `_test` e o restaura no fim.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { db } from "./setup";
import { runReadiness } from "@/modules/ops/readiness";

const dbName = () => new URL(process.env.DATABASE_URL!).pathname.slice(1);
/** Cliente NOVO de `@/lib/db` (o singleton fica guardado em globalThis fora de produção). */
async function freshAppClient() {
  const g = globalThis as unknown as { prisma?: unknown }; const saved = g.prisma;
  delete g.prisma; vi.resetModules();
  try { return (await import("@/lib/db")).db; } finally { g.prisma = saved; }
}
afterAll(async () => {
  await db.$executeRawUnsafe(`ALTER DATABASE "${dbName()}" RESET TimeZone`);
  await db.$disconnect();
});

describe("A-6 — fuso da sessão do banco", () => {
  it("padrão do banco em America/Sao_Paulo: a aplicação usa UTC e now() do banco bate com o relógio (sem deslocamento de 3h)", async () => {
    expect(dbName()).toMatch(/_test$/);
    await db.$executeRawUnsafe(`ALTER DATABASE "${dbName()}" SET TimeZone = 'America/Sao_Paulo'`);
    const app = await freshAppClient();
    try {
      const [s] = await app.$queryRaw<{ tz: string; t: Date }[]>`SELECT current_setting('TimeZone') AS tz, now()::timestamp AS t`;
      expect(s.tz).toBe("UTC");
      expect(Math.abs(s.t.getTime() - Date.now())).toBeLessThan(60_000);
    } finally { await app.$disconnect(); }
  });
  it("readiness: DATABASE_TIMEZONE confere o fuso efetivo da sessão", async () => {
    const c = (await runReadiness({})).checks.find((x) => x.id === "DATABASE_TIMEZONE");
    expect(c).toMatchObject({ status: "READY" });
  });
});
