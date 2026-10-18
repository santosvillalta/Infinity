/**
 * RISK_REGISTER sem contagem à mão (decisão do dono, 18/10/2026): o resumo é GERADO das linhas (`pnpm risk:summary`). Este teste é o
 * portão do formato — id único, severidade válida no começo da 2ª coluna (ou a da seção), fechado = severidade/título riscados — e
 * garante que nenhuma tabela de contagem nem a numeração de blocos voltem ao registro (linhas compartilhadas = conflito em toda junção).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compactIds, parseRiskRegister, parseSeverityCell, summarize } from "../../scripts/ops/risk-register";

const read = (f: string) => readFileSync(path.resolve(__dirname, "../..", f), "utf8").replace(/\r\n/g, "\n");
const REG = read("docs/06-riscos-e-bugs/RISK_REGISTER.md");

describe("formato das linhas do RISK_REGISTER", () => {
  const { rows, problems } = parseRiskRegister(REG);
  it("toda linha de risco tem id único e severidade válida (a mensagem diz a linha, sem imprimir o arquivo)", () => {
    expect(problems, problems.join("\n")).toEqual([]);
    expect(rows.length).toBeGreaterThan(100);
  });
  it("o resumo gerado tem CRITICAL, HIGH, MEDIUM e LOW e soma todas as linhas", () => {
    const s = summarize(rows);
    const total = (["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const).reduce((n, k) => n + s[k].open.length + s[k].closed.length, 0);
    expect(total).toBe(rows.length);
  });
  it("nenhuma tabela de contagem à mão nem a numeração de blocos no registro (ficam no comando e em RESERVAS.md)", () => {
    expect(REG).not.toMatch(/^\| (CRITICAL|HIGH|MEDIUM|LOW) \| \d+/m);
    expect(REG).not.toMatch(/^\| bloco \d/m);
    expect(REG).toMatch(/pnpm risk:summary/);
    expect(read("docs/06-riscos-e-bugs/RESERVAS.md")).toMatch(/^\| bloco 131–140 \|/m);
  });
});

describe("regras de leitura", () => {
  it("severidade no começo da 2ª coluna; riscada = fechado; reclassificada vale a não riscada", () => {
    expect(parseSeverityCell("MEDIUM")).toEqual({ severity: "MEDIUM", open: true });
    expect(parseSeverityCell("MEDIUM (MITIGADO no pacote)")).toEqual({ severity: "MEDIUM", open: true });
    expect(parseSeverityCell("LOW → **texto corrigido — CI pendente**")).toEqual({ severity: "LOW", open: true });
    expect(parseSeverityCell("~~MEDIUM~~ → **CORRIGIDO** (PR #25)")).toEqual({ severity: "MEDIUM", open: false });
    expect(parseSeverityCell("~~LOW~~ **fechado**")).toEqual({ severity: "LOW", open: false });
    expect(parseSeverityCell("~~HIGH~~ → MEDIUM")).toEqual({ severity: "MEDIUM", open: true });
  });
  it("2ª coluna sem severidade no começo, ou id repetido → problema com a linha", () => {
    expect(parseSeverityCell("**fechado**")).toBeNull();
    expect(parseSeverityCell("Texto que cita MEDIUM no meio")).toBeNull();
    const doc = ["## Adicionados em 01/01", "| ID | Sev. | Risco |", "|---|---|---|", "| R-01 | LOW | a |", "| R-01 | LOW | b |", "| R-02 | depois | c |"].join("\n");
    const { problems } = parseRiskRegister(doc);
    expect(problems.join("\n")).toMatch(/R-01 repetido \(linhas 4 e 5\)/);
    expect(problems.join("\n")).toMatch(/R-02 \(linha 6\)/);
  });
  it("nas tabelas por seção vale a seção; título riscado = fechado", () => {
    const doc = ["## HIGH", "| ID | Risco |", "|---|---|", "| R-01 | aberto |", "| R-03 | ~~resolvido~~ — RESOLVIDO |"].join("\n");
    expect(parseRiskRegister(doc).rows.map((r) => [r.id, r.severity, r.open])).toEqual([["R-01", "HIGH", true], ["R-03", "HIGH", false]]);
  });
  it("lista compacta de ids", () => {
    expect(compactIds(["R-10", "R-11", "R-12", "R-14", "R-15", "R-2"])).toBe("R-02, R-10 – R-12, R-14, R-15");
  });
});
