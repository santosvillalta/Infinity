/**
 * Arq 49 — cupom também na tela de finalizar a compra (docs/03-funcionalidades/CUPOM_NO_CHECKOUT.md). Teste da FONTE da tela (como os
 * de UX do checkout): o checkout reutiliza o MESMO `CouponBox` e as MESMAS actions do carrinho (nenhuma regra nova, nenhum valor do
 * navegador), refaz a revisão no servidor depois de aplicar/remover, não deixa "Finalizar" com cupom pendente e não deixa mexer no
 * cupom enquanto o pedido é finalizado. O dinheiro é provado pelos serviços reais em `tests/db/arq49-cupom-checkout.test.ts`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const flow = read("src/components/store/checkout/checkout-flow.tsx");
const box = read("src/components/store/coupon-box.tsx");
const page = read("src/app/(storefront)/checkout/page.tsx");
const service = read("src/modules/checkout/checkout.service.ts");

describe("o checkout reutiliza o CouponBox do carrinho (sem regra nova)", () => {
  it("importa e usa o CouponBox", () => {
    expect(flow).toMatch(/import \{ CouponBox \} from "@\/components\/store\/coupon-box"/);
    expect(flow).toMatch(/<CouponBox\b/);
  });
  it("o CouponBox continua chamando só as actions do carrinho, mandando só o código", () => {
    expect(box).toMatch(/import \{ applyCouponAction, removeCouponAction, type CartActionState \} from "@\/app\/\(storefront\)\/carrinho\/actions"/);
    expect(box).toMatch(/name="code"/);
    expect(box).not.toMatch(/name="(discount|total|price|amount)/i);
  });
  it("o checkout não chama nenhuma action de cupom própria nem calcula desconto", () => {
    expect(flow).not.toMatch(/applyCouponAction|removeCouponAction|validateCoupon/);
    // a caixa recebe só o que veio do servidor (código aplicado e aviso) e os avisos de tela; nenhum valor
    expect(flow).toMatch(/<CouponBox applied=\{coupon\} problem=\{couponProblem\} onChanged=\{onCouponChanged\} onBusyChange=\{onCouponBusy\} disabled=\{submitting\} \/>/);
  });
});

describe("depois de aplicar ou remover, os valores voltam do servidor", () => {
  it("o CouponBox avisa a tela (onChanged) quando o cupom foi aplicado ou removido", () => {
    expect(box).toMatch(/onChanged\?: \(\) => void/);
    expect(box).toMatch(/if \(state\.ok\) \{[^}]*cb\.current\.onChanged\?\.\(\)/);
    expect(box).toMatch(/await removeCouponAction\(\);[^}]*cb\.current\.onChanged\?\.\(\)/);
  });
  it("a tela apaga a revisão velha e pede outra ao servidor (checkoutReviewAction) quando havia revisão ou está na etapa 4", () => {
    const fn = flow.slice(flow.indexOf("const onCouponChanged"), flow.indexOf("};", flow.indexOf("const onCouponChanged")));
    expect(fn).toMatch(/setReview\(null\)/);
    expect(fn).toMatch(/fetchReview\(zipDigits, optionId\)/);
    expect(fn).toMatch(/review \|\| step === 4/);
  });
  it("só a resposta do ÚLTIMO pedido de revisão vale (a revisão pedida antes do cupom não sobrescreve a nova)", () => {
    expect(flow).toMatch(/const my = \+\+reviewSeq\.current;\s*const r = await checkoutReviewAction\(zip, option\);\s*if \(my !== reviewSeq\.current\) return;/);
  });
  it("o aviso do cupom que deixou de valer vem do servidor (couponProblem), na revisão e na página", () => {
    expect(service).toMatch(/const base = \{[^}]*couponProblem: cart\.couponProblem/);
    expect(page).toMatch(/couponProblem: summary\.couponProblem/);
    expect(flow).toMatch(/const couponProblem = review \? review\.couponProblem : initial\.couponProblem/);
    // Arq 51: o cupom inteiro vem do servidor (revisão ou página); só o DIGITADO vai à caixa (o do parceiro chega com `code: null`)
    expect(flow).toMatch(/const couponNow: CouponLike = review \? review\.coupon : initial\.coupon;\s*const coupon = couponNow\?\.code \?\? null;/);
  });
});

describe("corrida aplicar cupom × finalizar", () => {
  it("'Finalizar pedido' fica desligado enquanto um cupom está sendo aplicado ou removido", () => {
    expect(flow).toMatch(/if \(!review \|\| review\.totalCents == null \|\| sending\.current \|\| couponBusy > 0\) return/);
    expect(flow).toMatch(/disabled=\{submitting \|\| reviewing \|\| couponBusy > 0 \|\| !review/);
  });
  it("a caixa do cupom fica desligada enquanto o pedido é finalizado", () => {
    const usos = flow.match(/<CouponBox\b[^>]*>/g) ?? [];
    expect(usos.length).toBe(1);                                                   // um elemento só, usado no resumo e nos Valores
    for (const u of usos) expect(u).toMatch(/disabled=\{submitting\}/);
    expect(box).toMatch(/disabled=\{disabled \|\| busy\}/);
  });
  it("o CouponBox conta o pendente por transição (várias caixas na tela não se anulam) e solta ao desmontar", () => {
    expect(box).toMatch(/onBusyChange\?: \(busy: boolean\) => void/);
    expect(flow).toMatch(/setCouponBusy\(\(n\) => Math\.max\(0, n \+ \(b \? 1 : -1\)\)\)/);
    expect(box).toMatch(/\(\) => \(\) => \{ if \(reported\.current\) cb\.current\.onBusyChange\?\.\(false\); \}/);
    expect(box).toMatch(/if \(busy !== reported\.current\)/);
  });
});

describe("celular e computador, teclado e leitor de tela", () => {
  it("aparece no resumo (coluna do computador e resumo recolhível do celular) e, no celular, colado aos Valores da revisão", () => {
    const resumo = flow.slice(flow.indexOf("const summary = ("), flow.indexOf("const totalText"));
    expect(resumo).toMatch(/\{couponBox\}/);
    expect(flow).toMatch(/const couponBox = \(<CouponBox\b/);
    const valores = flow.slice(flow.indexOf("<h3 className=\"text-sm font-semibold\">Valores</h3>"), flow.indexOf("<FiscalNotice"));
    expect(valores).toMatch(/<div className="mt-3 lg:hidden" data-testid="cupom-valores">\{couponBox\}<\/div>/);
  });
  it("nada depende de hover: abre por <details>/<summary> e botões de verdade; campo com rótulo e erro ligado ao campo", () => {
    expect(box).toMatch(/<details\b/);
    expect(box).toMatch(/<summary\b/);
    expect(box).toMatch(/<label htmlFor=\{ids\.input\} className="sr-only">Código do cupom<\/label>/);
    expect(box).toMatch(/aria-describedby=\{msg \? ids\.msg : undefined\}/);
    expect(box).toMatch(/role="alert"/);
  });
  it("cupom aplicado é anunciado (role=status) e o foco não se perde quando a caixa troca de estado", () => {
    expect(box).toMatch(/role="status"/);
    expect(box).toMatch(/role="status" className="flex flex-wrap /);                 // na coluna estreita, "Remover" desce de linha (não vaza)
    expect(box).toMatch(/focusNext\.current/);
  });
});
