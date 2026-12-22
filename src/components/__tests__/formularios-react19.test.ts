import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { couponSummary } from "@/modules/coupons/coupon-rules";

/**
 * R-222: o React 19 reinicia `<form action>` depois da resposta. Formulário com `useActionState` e campo que guarda escolha precisa de `useKeepForm`;
 * exceção só aqui, com o motivo.
 */
const EXCEPTIONS: Record<string, string> = {
  "admin/shipping-test.tsx": "envia por onSubmit: sem reset",
  "admin/mfa-forms.tsx": "a caixa fica fora do formulário; dentro só há o código",
  "store/product/purchase-panel.tsx": "o formulário só tem campos ocultos; os rádios ficam fora dele",
  "admin/partner-form.tsx": "corrigido no PR #253, que já altera este arquivo",
};
const root = path.join(__dirname, "..");
const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => f.replace(/\\/g, "/"));
const risky = (s: string) => /useActionState/.test(s) && /<form\b/.test(s) && /type="(checkbox|radio)"|<select\b|<Select\b|defaultValue=|defaultChecked/.test(s);
const all = files.map((f) => [f, readFileSync(path.join(root, f), "utf8")] as const).filter(([, s]) => risky(s));

describe("formulários com action e escolha (R-222)", () => {
  it("a busca acha os formulários conhecidos", () => {
    const names = all.map(([f]) => f);
    for (const f of ["admin/coupon-form.tsx", "admin/product-form.tsx", "store/account/review-form.tsx", "store/payment-box.tsx"]) expect(names).toContain(f);
  });
  it.each(all)("%s mantém as escolhas, ou é exceção com motivo", (f, s) => {
    if (EXCEPTIONS[f]) return;
    const forms = [...s.matchAll(/<form\b[^>]*\baction=\{formAction\}[^>]*>/g)].map((m) => m[0]);
    expect(s).toMatch(/useKeepForm\((true|!!state\.error)\)/);
    expect(s).toMatch(/<form ref=\{/);
    // o formulário só com senha provisória (sem escolha) não precisa; os demais com `formAction` levam o ref
    if (f !== "admin/user-password-forms.tsx") for (const tag of forms) expect(tag).toMatch(/ref=\{/);
  });
});

describe("mensagem de cupom gravado (R-222)", () => {
  it("diz tipo, valor e situação", () => {
    expect(couponSummary({ type: "fixed", value: 2000, isActive: false }).replace(/\s/g, " ")).toBe("R$ 20,00 de desconto, pausado");
    expect(couponSummary({ type: "percent", value: 20, isActive: true })).toBe("20% de desconto, ativo");
    expect(couponSummary({ type: "free_shipping", value: 0, isActive: true })).toBe("frete grátis, ativo");
  });
});
