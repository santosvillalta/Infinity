/**
 * V-62 — bloqueadores de anúncio (AdBlock, uBlock, Adblock Plus) escondem elementos pelo NOME: a lista EasyList tem milhares de
 * seletores genéricos (`.ad-table`, `.ad-box`, `#banner-ad`…) que valem em QUALQUER site. Em 24/10/2026 o `.ad-table` (tabela do
 * painel) fez a lista de orçamentos sumir no Chrome do dono. Guarda: nenhuma classe, id ou atributo de estilo do código usa os
 * prefixos que a EasyList caça (`ad-`, `ads-`, `adv-`, `advert-`, `banner-`, `sponsor-`, `promo-`…). Prova da varredura completa
 * (13.634 seletores genéricos × telas do painel e da loja): docs/evidence/v62/.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" || e.name === "node_modules" ? [] : files(p);
    return /\.(tsx|ts|css)$/.test(e.name) ? [p] : [];
  });
}
// prefixo caçado + separador hífen (classes/ids); `promo_price` etc. são colunas do banco, com sublinhado — não são classe
const ARRISCADO = /(?<![A-Za-z0-9_-])(ad|ads|adv|advert|advertisement|advertising|banner|sponsor|sponsored|promo|adbox|adslot|adsbox|adblock)-[A-Za-z0-9-]+/g;

describe("V-62 — nada de nome que bloqueador de anúncio esconde", () => {
  it("nenhuma classe/id em src/ com prefixo da EasyList (ad-, banner-, sponsor-, promo-…)", () => {
    const achados: string[] = [];
    for (const f of files(path.join(ROOT, "src"))) {
      const t = readFileSync(f, "utf8");
      for (const m of t.matchAll(ARRISCADO)) achados.push(`${path.relative(ROOT, f).split(path.sep).join("/")}: ${m[0]}`);
    }
    expect(achados, `troque estes nomes (bloqueadores de anúncio escondem o elemento):\n${achados.join("\n")}`).toEqual([]);
  });

  it("a tabela do painel usa a classe nova `adm-tabela` (o CSS e o componente batem)", () => {
    const css = readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    const ui = readFileSync(path.join(ROOT, "src/components/admin/ui/index.tsx"), "utf8");
    expect(css).toContain(".adm .adm-tabela tr");
    expect(ui).toContain('className="adm-tabela');
  });
});
