/**
 * Revisão do PR #54 (MÉDIA-1, BAIXA-3, BAIXA-4) — o topo "Próxima ação" na página do pedido do painel:
 *  - é calculado DEPOIS das leituras da página, com as pendências de dinheiro lidas pelo serviço (`orderMoneyAttention`);
 *  - cada destino do botão existe na página, no título da seção (ou na própria seção), focável — o leitor de tela anuncia
 *    para onde foi (o Next leva o foco até o alvo da âncora);
 *  - trecho do topo (renderização real): com `orders.status`, link que só leva à seção e diz isso; sem, só o texto.
 * Lê o código da página como `config/__tests__/checkout-session-panel.test.ts`.
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NEXT_STEP_TARGETS } from "../next-step";
const { createElement } = React;
(globalThis as unknown as { React: typeof React }).React = React;

const page = readFileSync("src/app/(admin)/admin/pedidos/[id]/page.tsx", "utf8");

describe("página do pedido × próxima ação", () => {
  it("a próxima ação é calculada depois do Promise.all, com as pendências de dinheiro do serviço", () => {
    const all = page.indexOf("await Promise.all(");
    const money = page.indexOf("await orderMoneyAttention(user, o.id)");
    const step = page.indexOf("orderNextStep(");
    expect(all).toBeGreaterThan(0);
    expect(money).toBeGreaterThan(all);
    expect(step).toBeGreaterThan(money);
    expect(page).toMatch(/orderNextStep\(\{[^)]*\.\.\.money \}\)/);
  });

  it("cada destino do botão existe na página como alvo focável (título da seção ou a própria seção)", () => {
    for (const t of NEXT_STEP_TARGETS) {
      const anchored = new RegExp(`anchorId="${t}"`).test(page);
      const own = new RegExp(`id=(?:"${t}"|\\{[^}]*"${t}"[^}]*\\}) tabIndex=\\{[^}]*-1[^}]*\\}`).test(page);
      expect(anchored || own, `destino "${t}"`).toBe(true);
    }
    expect(page).not.toMatch(/<div id="[a-z]+" className=\{anchor\} \/>/);          // alvo vazio (nada a anunciar) não volta
  });
});

describe("trecho do topo (NextStepAction)", () => {
  type Mod = typeof import("@/components/admin/next-step-action");
  let NextStepAction: Mod["NextStepAction"];
  beforeAll(async () => { ({ NextStepAction } = await import("@/components/admin/next-step-action")); });
  const html = (step: Parameters<Mod["NextStepAction"]>[0]["step"], canWrite: boolean) => renderToStaticMarkup(createElement(NextStepAction, { step, canWrite }));

  it("com permissão de mudar o pedido: link para a seção, com nome acessível que diz que só leva até lá", () => {
    const out = html({ label: "Conferir a cobrança retida no Mercado Pago", target: "mercadopago" }, true);
    expect(out).toContain('href="#mercadopago"');
    expect(out).toContain('aria-label="Conferir a cobrança retida no Mercado Pago — ir para a seção “Pagamento pelo Mercado Pago”"');
    expect(out).toContain('data-next-step="mercadopago"');
  });
  it("sem permissão de mudar o pedido (sem orders.status): só o texto, sem link", () => {
    const out = html({ label: "Resolver a disputa no Mercado Pago", target: "mercadopago" }, false);
    expect(out).not.toContain("<a");
    expect(out).toContain('data-next-step="info"');
    expect(out).toContain("Próxima ação:");
    expect(out).toContain("Resolver a disputa no Mercado Pago");
  });
  it("'Aguardar pagamento' só informa, mesmo com permissão; pedido encerrado sem nada", () => {
    expect(html({ label: "Aguardar pagamento", target: null }, true)).not.toContain("<a");
    expect(html(null, true)).toBe("");
  });
});

describe("baixos parte 3 — R-114 (resíduo 2 da conferência do #54): cancelar com cobrança RETIDA", () => {
  it("com cobrança retida, o cartão 'Cancelar' avisa que cancelar NÃO devolve esse dinheiro (devolução pelo painel do Mercado Pago); sem retida, o texto de sempre", () => {
    expect(page).toMatch(/money\.heldCharge\s*\?/);
    expect(page).toContain("Há uma cobrança retida deste pedido no Mercado Pago");
    expect(page).toContain("cancelar não devolve esse dinheiro");
    expect(page).toContain("A cobrança retida no Mercado Pago NÃO é devolvida por aqui");
    // o "não envolve devolver dinheiro" só aparece no ramo SEM retida
    const i = page.indexOf("não envolve devolver dinheiro");
    expect(i).toBeGreaterThan(page.indexOf("Há uma cobrança retida deste pedido no Mercado Pago"));
  });
});

describe("baixos parte 3 — BAIXA-F do #54: Section com anchorId (renderização real)", () => {
  it("o id vai para o TÍTULO, focável (tabIndex=-1); sem anchorId, o título não ganha id nem tabIndex", async () => {
    const { Section } = await import("@/components/admin/ui");
    type SectionProps = React.ComponentProps<typeof Section>;   // os filhos vão como argumento (regra do lint)
    const com = renderToStaticMarkup(createElement(Section, { title: "Pagamento", anchorId: "pagamento" } as SectionProps, createElement("p", null, "x")));
    expect(com).toMatch(/<h2 id="pagamento" tabindex="-1"[^>]*>Pagamento<\/h2>/);
    const sem = renderToStaticMarkup(createElement(Section, { title: "Pagamento" } as SectionProps, createElement("p", null, "x")));
    expect(sem).toMatch(/<h2 class="[^"]*">Pagamento<\/h2>/);
    expect(sem).not.toMatch(/tabindex/);
  });
});
