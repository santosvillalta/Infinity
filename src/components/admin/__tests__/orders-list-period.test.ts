/**
 * Item 2 da prévia de UI/UX — lista de pedidos do painel × período. Lê o código das páginas (como
 * `config/__tests__/checkout-session-panel.test.ts`): a lista usa a faixa de atalhos compartilhada com "Todo o período" e
 * mantém os filtros da tela; a paginação leva "De / Até" (antes, a página 2 perdia o período); o Financeiro usa a mesma faixa.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const orders = readFileSync("src/app/(admin)/admin/pedidos/page.tsx", "utf8");
const finance = readFileSync("src/app/(admin)/admin/financeiro/page.tsx", "utf8");

describe("lista de pedidos × período", () => {
  it("faixa de atalhos compartilhada, com 'Todo o período' e os filtros da tela", () => {
    expect(orders).toMatch(/<DateShortcutNav path="\/admin\/pedidos" keep=\{keep\} from=\{from\} to=\{to\} allLabel="Todo o período" \/>/);
    expect(orders).toMatch(/const keep = \{ q: sp\.q, status: sp\.status, estorno: [^}]*pagamento: [^}]*\}/);
  });
  it("a paginação leva De / Até (os válidos) e os outros filtros", () => {
    expect(orders).toMatch(/periodHref\("\/admin\/pedidos", \{ from, to \}, \{ \.\.\.keep, page: String\(n\) \}\)/);
    expect(orders).not.toMatch(/href=\{`\?q=/);                                                   // o link antigo, sem período
  });
  it("Financeiro: a mesma faixa (sem 'Todo o período'), nada de marcação própria", () => {
    expect(finance).toMatch(/<DateShortcutNav path="\/admin\/financeiro" keep=\{\{ channel, g: granularity \}\} from=\{sp\.from\} to=\{sp\.to\} \/>/);
    expect(finance).not.toMatch(/dateShortcuts\(\)\.map/);
  });
});
