/**
 * R-98 — ordem de subida em produção: `app` e `worker` só sobem depois que o `migrate` terminou com sucesso (e com o banco
 * saudável). Lê o `docker-compose.prod.yml` como texto: cada serviço é o bloco entre o nome dele e o próximo serviço.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const compose = readFileSync(path.resolve(__dirname, "../../docker-compose.prod.yml"), "utf8");
const block = (service: string) => {
  const m = new RegExp(`^  ${service}:\\n([\\s\\S]*?)(?=^  [a-z][\\w-]*:\\n|^\\S)`, "m").exec(compose.replace(/\r\n/g, "\n"));
  if (!m) throw new Error(`serviço ${service} não encontrado`);
  return m[1]!;
};

describe("R-98 — docker-compose.prod.yml", () => {
  for (const service of ["app", "worker", "worker-ml"]) {
    it(`${service} espera o migrate terminar com sucesso e o banco saudável`, () => {
      const b = block(service);
      expect(b).toMatch(/depends_on:[\s\S]*migrate:\s*\{\s*condition:\s*service_completed_successfully\s*\}/);
      expect(b).toMatch(/depends_on:[\s\S]*db:\s*\{\s*condition:\s*service_healthy\s*\}/);
    });
  }
  it("worker-ml (Mercado Livre, A-1): processo próprio, perfil `ml` (não sobe com o up normal), comando jobs:ml", () => {
    const b = block("worker-ml");
    expect(b).toMatch(/profiles:\s*\["ml"\]/);
    expect(b).toContain("\"jobs:ml\"");
    expect(block("worker")).toContain("\"jobs:run\"");
  });
});
