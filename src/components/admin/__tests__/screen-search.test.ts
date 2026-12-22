/** "Ir para uma tela…" (PAINEL_MENU.md): acha pelo nome novo, pelo antigo e por palavras comuns; só telas que a pessoa pode abrir. */
import { describe, expect, it } from "vitest";
import { visibleNav } from "../../../../config/admin-menu";
import { roles } from "../../../../config/roles";
import { searchScreens } from "../screen-search-model";

const admin = visibleNav(() => true);
const hrefs = (q: string, nav = admin) => searchScreens(nav, q).map((r) => r.href);
const de = (papel: keyof typeof roles) => { const p: readonly string[] = roles[papel]; return visibleNav((x) => p.includes(x)); };

describe("busca de telas do painel", () => {
  it.each([
    ["cupom", "/admin/cupons"], ["frete", "/admin/frete"], ["lucro", "/admin/financeiro"], ["financeiro", "/admin/financeiro"],
    ["pós-venda", "/admin/pos-venda"], ["pos venda", "/admin/pos-venda"], ["devolucao", "/admin/pos-venda"], ["operação de hoje", "/admin/operacao"],
    ["atendimento", "/admin/atendimento"], ["trabalhos", "/admin/trabalhos"], ["projetos", "/admin/trabalhos"], ["privacidade", "/admin/privacidade"],
    ["busca inteligente", "/admin/busca"], ["importação", "/admin/importacao"], ["desempenho por canal", "/admin/canais"],
    ["marca", "/admin/categorias"], ["senha", "/admin/usuarios"], ["CNPJ", "/admin/empresa"], ["garantia", "/admin/politicas"],
  ])("“%s” leva à tela certa", (q, href) => { expect(hrefs(q)[0]).toBe(href); });

  it("o nome de uma entrada traz as abas dela", () => {
    expect(hrefs("relatórios")).toEqual(expect.arrayContaining(["/admin/financeiro", "/admin/canais", "/admin/busca"]));
  });
  it("“mercado livre” mostra o canal e a importação", () => { expect(hrefs("mercado livre")).toEqual(expect.arrayContaining(["/admin/canais", "/admin/importacao"])); });
  it("cada resultado diz onde fica", () => {
    expect(searchScreens(admin, "cupons")[0]).toEqual({ href: "/admin/cupons", label: "Cupons", group: "Promoções" });
  });
  it("vazio ou sem nada parecido: nenhum resultado", () => {
    for (const q of ["", "   ", "xyzzy"]) expect(searchScreens(admin, q)).toEqual([]);
  });
  it("no máximo 8 resultados", () => { expect(searchScreens(admin, "a").length).toBeLessThanOrEqual(8); });
  it("nunca mostra tela que o papel não pode abrir", () => {
    expect(hrefs("cupom", de("estoque"))).toEqual([]);
    expect(hrefs("lucro", de("atendimento"))).toEqual([]);
    expect(hrefs("clientes", de("atendimento"))).toEqual([]);
    for (const papel of Object.keys(roles) as (keyof typeof roles)[]) {
      const pode = new Set(de(papel).flatMap((g) => g.items.map((i) => i.href)));
      for (const q of ["a", "e", "o", "cupom", "frete", "lucro", "usuarios"]) for (const h of hrefs(q, de(papel))) expect(pode.has(h), `${papel} ${q} ${h}`).toBe(true);
    }
  });
});
