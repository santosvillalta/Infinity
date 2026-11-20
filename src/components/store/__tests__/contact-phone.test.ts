import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ContactPhone } from "../contact-phone";

const render = (props: Parameters<typeof ContactPhone>[0]) => renderToStaticMarkup(createElement(ContactPhone, props));
const src = (f: string) => readFileSync(f, "utf8");

describe("telefone por extenso como link tel: (Merchant, 18/11/2026) — sem depender de banco", () => {
  it("com número: texto por extenso, href tel:+55… e alvo de toque de 44 px", () => {
    const html = render({ display: "(11) 97036-4657", tel: "tel:+5511970364657", className: "mt-3" });
    expect(html).toContain('href="tel:+5511970364657"');
    expect(html).toContain(">(11) 97036-4657<");
    expect(html).toContain("Telefone:");
    expect(html).toContain("min-h-11");
    expect(html).not.toContain("min-h-10");
  });
  it("sem número (ou só um dos dois): não desenha nada", () => {
    expect(render({ display: null, tel: null })).toBe("");
    expect(render({ display: "(11) 97036-4657", tel: null })).toBe("");
    expect(render({ display: undefined, tel: "tel:+5511970364657" })).toBe("");
  });
  it("o rodapé e o Contato usam o componente, com os dados de storeContact (nada fixo no código)", () => {
    const footer = src("src/app/(storefront)/layout.tsx"), contato = src("src/app/(storefront)/institucional/[slug]/page.tsx");
    for (const f of [footer, contato]) {
      expect(f).toContain("<ContactPhone");
      expect(f).toContain("contact.phoneDisplay");
      expect(f).toContain("contact.phoneTel");
      expect(f).not.toMatch(/97036|tel:\+55\d/);
    }
  });
  it("o convite de compatibilidade também tem alvo de 44 px", () => {
    expect(src("src/components/store/product/product-view.tsx")).toMatch(/data-testid="convite-compatibilidade"[\s\S]*?ui-link inline-flex min-h-11/);
  });
});
