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

// revisão do #111: a EasyList também tem `.ad`, `.ads`, `.banner`, `.sponsored`, `.top-ad`, `.footer-banner`, `[data-ad-…]`
const PUROS = new Set(["ad", "ads", "adv", "advert", "advertisement", "advertising", "banner", "banners", "sponsor", "sponsored",
  "promo", "promoted", "adbox", "adslot", "adsbox", "adblock"]);
const FIM = /-(ad|ads|advert|advertisement|banner|banners|sponsor|sponsored|promo|adbox|adslot)$/;
/** nome de classe/id (sem a variante do Tailwind, ex.: `md:`) que É o termo ou TERMINA nele */
const arriscado = (t: string) => { const nome = t.split(":").pop()!; return PUROS.has(nome) || FIM.test(nome); };

describe("V-62 — nada de nome que bloqueador de anúncio esconde", () => {
  it("nenhuma classe/id em src/ com prefixo da EasyList (ad-, banner-, sponsor-, promo-…)", () => {
    const achados: string[] = [];
    for (const f of files(path.join(ROOT, "src"))) {
      const t = readFileSync(f, "utf8");
      for (const m of t.matchAll(ARRISCADO)) achados.push(`${path.relative(ROOT, f).split(path.sep).join("/")}: ${m[0]}`);
    }
    expect(achados, `troque estes nomes (bloqueadores de anúncio escondem o elemento):\n${achados.join("\n")}`).toEqual([]);
  });

  it("nenhuma classe/id que SEJA o termo (ad, banner, promo…) ou TERMINE nele (top-ad, footer-banner…), nem data-ad-*", () => {
    const achados: string[] = [];
    for (const f of files(path.join(ROOT, "src"))) {
      const t = readFileSync(f, "utf8");
      const rel = path.relative(ROOT, f).split(path.sep).join("/");
      const nomes: string[] = [];
      if (f.endsWith(".css")) for (const m of t.matchAll(/[.#]([A-Za-z_][A-Za-z0-9_-]*)/g)) nomes.push(m[1]!);
      else {
        // valores de className/id (literais, template e as strings dentro de cn(...)) — onde nascem classes e ids
        for (const m of t.matchAll(/\b(?:className|id)=(?:"([^"]*)"|\{`([^`]*)`\}|\{"([^"]*)"\})/g)) nomes.push(...(m[1] ?? m[2] ?? m[3] ?? "").split(/\s+/));
        for (const m of t.matchAll(/\bcn\(([^)]*)\)/g)) for (const s of m[1]!.matchAll(/"([^"]*)"/g)) nomes.push(...s[1]!.split(/\s+/));
        for (const m of t.matchAll(/\bdata-ad[-=\s>]/g)) achados.push(`${rel}: ${m[0].trim()}`);
      }
      for (const n of nomes) if (n && arriscado(n)) achados.push(`${rel}: ${n}`);
    }
    expect(achados, `troque estes nomes (bloqueadores de anúncio escondem o elemento):\n${achados.join("\n")}`).toEqual([]);
  });

  it("a regra pega os casos conhecidos da EasyList (sem falso positivo nos utilitários do painel)", () => {
    for (const n of ["ad", "ads", "banner", "promo", "sponsored", "advertisement", "top-ad", "footer-banner", "side-ads", "md:banner"]) expect(arriscado(n), n).toBe(true);
    for (const n of ["bg-ad-raised", "text-ad-muted", "adm-tabela", "load", "header", "promocoes", "badge"]) expect(arriscado(n), n).toBe(false);
  });

  it("a tabela do painel usa a classe nova `adm-tabela` (o CSS e o componente batem)", () => {
    const css = readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    const ui = readFileSync(path.join(ROOT, "src/components/admin/ui/index.tsx"), "utf8");
    expect(css).toContain(".adm .adm-tabela tr");
    expect(ui).toContain('className="adm-tabela');
  });
});
