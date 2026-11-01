/**
 * Revisão do #186, ALTA-1 (RG-10/R-185): o `/api/health` PURO é a trava de subida e de emergência — HEALTHCHECK do Docker,
 * `infinity-atualizar`, `infinity-pagamento`, `05-proxy.sh` e o smoke do CI. Ele continua 200 com o banco ok mesmo com o worker
 * parado; o 503 por worker velho só sai em `/api/health?worker=1`, que é do UptimeRobot e de mais ninguém. Este teste trava o contrato:
 * nenhum desses pontos pode passar a usar o endereço "estrito" (eles diriam "loja fora do ar" e voltariam atrás com a loja de pé).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const read = (f: string) => readFileSync(path.join(ROOT, f), "utf8");
const GATES = ["Dockerfile", "scripts/deploy/atualizar.sh", "scripts/deploy/pagamento.sh", "scripts/deploy/05-proxy.sh", "scripts/ci/docker-image-smoke.sh"];

describe("travas de subida usam o /api/health PURO (o 503 do worker é só do UptimeRobot)", () => {
  for (const f of GATES) {
    it(`${f} consulta /api/health sem ?worker=`, () => {
      const t = read(f);
      expect(t, `${f} não cita /api/health`).toMatch(/\/api\/health/);
      expect(t).not.toMatch(/\/api\/health\?[^"'\s]*worker=/);
    });
  }
  it("o nginx do 05-proxy.sh libera /api/health por casamento EXATO (o ?worker=1 do UptimeRobot passa pela mesma regra, sem senha de porta)", () => {
    expect(read("scripts/deploy/05-proxy.sh")).toMatch(/location = \/api\/health \{\s*\n\s*auth_basic off;/);
  });
  it("a rota só devolve 503 por worker velho no modo estrito (?worker=1)", () => {
    const route = read("src/app/api/health/route.ts");
    expect(route).toMatch(/searchParams\.get\("worker"\) === "1"/);
    expect(route).toMatch(/strict && worker === "stale"/);
  });
});
