/**
 * r259 M-1 (PAINEL_ROLAGEM.md): como a tela não sobe mais, o "deu certo" não pode existir só no alto da página.
 * Nas 7 telas que o mostravam no lugar, o SUCESSO é o aviso flutuante (SuccessToast); erro e aviso continuam no alto.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const TELAS = ["pedidos/[id]", "precos/[offerId]", "orcamentos/[id]", "custos", "importacao/[id]", "produtos/planilha/[id]", "integracoes"];

describe("painel: confirmação de sucesso à vista", () => {
  it.each(TELAS)("%s", (tela) => {
    const fonte = readFileSync(`src/app/(admin)/admin/${tela}/page.tsx`, "utf8");
    expect(fonte).toContain("<SuccessToast");
    expect(fonte, "sucesso desenhado só no alto").not.toMatch(/\b(ok|msg)\b[^{}<]*&&\s*<(Alert|Feedback)\b/);
    expect(fonte, "o erro continua no lugar, no alto").toMatch(/erro && <(Alert|Feedback) kind="error">/);
  });

  it("integracoes: a volta de sucesso do Mercado Livre (Desconectar) também fica à vista (r259 B-3)", () => {
    const fonte = readFileSync("src/app/(admin)/admin/integracoes/page.tsx", "utf8");
    expect(fonte).toMatch(/disconnected: \{ kind: "ok"/);                // Desconectar é um "deu certo"
    expect(fonte).toMatch(/volta\.kind === "ok" \? <SuccessToast text=\{volta\.text\}/);
    expect(fonte, "o sucesso não pode cair no aviso do alto").not.toMatch(/\{volta && <(Alert|Feedback)\b/);
  });
});
