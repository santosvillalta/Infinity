/**
 * B1 (R-02) — reautenticação nas ações críticas, travada pelo CÓDIGO (docs/05-seguranca/R-02_2FA_PAINEL.md §2.1 e §4.6):
 *  - a lista de chaves `stepUp` do catálogo é exatamente a do documento (pedido do dono: estorno, preço em massa, Empresa e
 *    WhatsApp, liberar códigos, usuários e papéis — mais a própria segurança);
 *  - toda server action ligada a uma dessas chaves (registro ACTION_IMPACT) chama `requireStepUp`;
 *  - toda tela que usa essas actions mostra o campo do código (`<StepUpField>`, direto ou pela prop `stepUp`);
 *  - a sessão do painel vem SEMPRE do servidor (`resolveAdminSession`) e o Auth.js só aceita o bilhete de uso único.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_ACTIONS } from "../admin-actions";
import { ACTION_IMPACT } from "../admin-action-impact";

const ADMIN = join("src", "app", "(admin)", "admin");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const read = (p: string) => readFileSync(p, "utf8");
const STEP_UP_KEYS = Object.entries(ADMIN_ACTIONS).filter(([, d]) => (d as { stepUp?: boolean }).stepUp === true).map(([k]) => k).sort();
/** Sem comentários (um `requireStepUp(` comentado não conta — revisão do #69, P-9). */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");

/** Corpo de uma action exportada: do `export` dela até o próximo `export` do arquivo. */
function actionBody(file: string, name: string) {
  const src = read(file);
  const m = new RegExp(`^export (?:async )?function ${name}\\b|^export const ${name}\\s*=`, "m").exec(src);
  if (!m) throw new Error(`${name} não encontrada em ${file}`);
  const rest = src.slice(m.index + m[0].length);
  const next = rest.search(/^export /m);
  return next < 0 ? rest : rest.slice(0, next);
}
const stepUpActions = () => Object.entries(ACTION_IMPACT)
  .filter(([a, v]) => !a.startsWith("link:") && Array.isArray(v) && v.some((k) => STEP_UP_KEYS.includes(k)))
  .map(([a]) => { const i = a.lastIndexOf("/"); return { dir: a.slice(0, i), name: a.slice(i + 1), id: a }; });

describe("reautenticação nas ações críticas", () => {
  it("as chaves com reautenticação são exatamente as do documento", () => {
    expect(STEP_UP_KEYS).toEqual([
      "access.deactivate", "access.mfa_change", "access.mfa_reset", "access.password_reset", "access.reactivate", "access.recovery_regenerate", "access.revoke_all_sessions", "access.roles", "access.user_create",
      "ads.google_tag",                                                                      // R-220 (#233, M-2): o código AW- é o DESTINO dos dados dos visitantes; desligar (ads.google_tag_off) não pede
      "bundle.change", "cancellation.refund",                                                // 2ª revisão do #69, N-3: kit e categoria
      "catalog_import.apply", "catalog_import.rollback",                                     // planilha de produtos: preço e custo em massa (D8)
      "category.change", "coupon.resume", "coupon.save", "customer.unlock_codes",              // cupom: desconto no carrinho (CUPONS_PAINEL.md)
      "guide.publish",                                                                       // guia publicado = orientação em nome da loja (GUIAS.md)
      "ml.connect",                                                                          // Mercado Livre E1-a: autoriza uma conta externa (MERCADO_LIVRE_INTEGRACAO.md §5.6)
      "order.pickup_code_reset",
      "partner.resume", "partner.save",                                                     // R-221 (Arq 51): link de parceiro = desconto automático para quem clicar (LINK_PARCEIRO.md)                                                             // retirada expressa: código novo destrava a entrega da peça
      "price.advanced", "price.set", "price.tiers",                                          // revisão do #69, P-2
      "privacy.request_create", "privacy.request_status",                                    // LGPD PR-L4: registro dos pedidos do titular (dado pessoal)
      "product.category",                                                                    // N-3; 3ª revisão (R3-4): em qualquer situação do produto
      "promotion.publish", "promotion.resume", "promotion.update_live",
      "quote.convert", "quote.edit_sent", "quote.send", "quote.send_offline",                // P-2; N-3: orçamento já enviado
      "refund.confirm_manual", "refund.execute", "refund.return",
      "shipping.dispatch_days", "shipping.free_above", "shipping.origin", "shipping.pickup_express", "shipping.table",                            // P-2 e P-11
      "store.company", "store.guide_texts", "store.maintenance_plans", "store.owner_notices", "store.policy", "store.security_alerts",   // pacotes da manutenção: compromisso na loja, como a política (TRABALHOS_E_MANUTENCAO.md §11)
                     // P-11; N-1 do #64: o e-mail dos avisos de venda recebe cada venda paga; M-7 do #70: o destino dos alertas
    ]);
  });

  it("as actions críticas são as esperadas (estorno, promoção, Empresa, liberar códigos, usuários, segurança)", () => {
    expect(stepUpActions().map((a) => a.id).sort()).toEqual([
      "atendimento/codigos/unlockCodesAction", "categorias/updateCategoryAction", "cupons/createCouponAction", "cupons/resumeCouponAction", "cupons/updateCouponAction", "empresa/saveAlertsEmailAction", "empresa/saveCompanyAction", "empresa/saveOwnerNoticesAction", "empresa/savePolicyAction",
      "frete/addRuleAction", "frete/removeRuleAction", "frete/saveDispatchDaysAction", "frete/saveFreeShippingAction", "frete/saveOriginAction", "frete/savePickupExpressAction", "frete/saveTableOptionsAction",
      "guias/publishGuideAction", "guias/saveGuideTextsAction",
      "integracoes/connectAction", "integracoes/saveAdsTrackingAction",
      "orcamentos/addItemAction", "orcamentos/convertAction", "orcamentos/removeItemAction", "orcamentos/statusAction", "orcamentos/termsAction", "orcamentos/updateItemAction",
      "pacotes/saveMaintenancePlansAction", "parceiros/createPartnerAction", "parceiros/resumePartnerAction", "parceiros/updatePartnerAction", "pedidos/refundAction", "pedidos/resetPickupCodeAction", "pos-venda/confirmManualRefundAction", "pos-venda/executeCancellationAction", "pos-venda/refundAction",
      "precos/advancedPriceAction", "precos/quickPriceAction", "precos/tiersAction",
      "privacidade/changeRequestStatusAction", "privacidade/registerRequestAction",
      "produtos/addBundleComponentAction", "produtos/planilha/applyCatalogAction", "produtos/planilha/rollbackCatalogAction", "produtos/removeBundleComponentAction", "produtos/setOfferPriceAction", "produtos/updateProductAction",
      "promocoes/resumePromotionAction", "promocoes/savePromotionAction",
      "seguranca/regenerateRecoveryCodesAction", "seguranca/startMfaChangeAction",
      "usuarios/createUserAction", "usuarios/resetMfaAction", "usuarios/resetPasswordAction", "usuarios/revokeAllSessionsAction", "usuarios/setActiveAction", "usuarios/setRolesAction",
    ]);
  });

  it("toda action ligada a uma chave com reautenticação chama requireStepUp com a CHAVE escrita (permissão antes do código; comentário não conta)", () => {
    const faltando = stepUpActions().filter(({ dir, name, id }) => {
      const body = code(actionBody(join(ADMIN, ...dir.split("/"), "actions.ts"), name));
      const keys = (ACTION_IMPACT[id as keyof typeof ACTION_IMPACT] as readonly string[]).filter((k) => STEP_UP_KEYS.includes(k));
      const calls = [...body.matchAll(/\bawait requireStepUp\(([^;]*)\)/g)].map((m) => m[1]);
      return !calls.some((args) => keys.some((k) => args.includes(`"${k}"`)));
    });
    expect(faltando.map((a) => a.id), "actions críticas sem `await requireStepUp(…, \"<chave>\")`").toEqual([]);
  });

  /** Onde a reautenticação não é a 1ª espera da action, o motivo fica escrito (revisão do #69, P-9). */
  const STEP_UP_NOT_FIRST: Record<string, string> = {
    "pos-venda/executeCancellationAction": "estorno decidido DEPOIS do plano travado no banco: o serviço chama a reautenticação antes de qualquer efeito; cancelamento não pago não pede (B-8)",
    // 3ª revisão do #69 (R3-3/R3-8): o código é decidido pelo estado do orçamento DO ITEM, lido sob a trava do serviço
    "orcamentos/addItemAction": "chave decidida DENTRO da trava do orçamento (beforeEdit): enviado pede o código, em análise não — pelo orçamento que será editado, nunca pelo campo da tela (R3-3)",
    "orcamentos/updateItemAction": "chave decidida DENTRO da trava pelo orçamento DO ITEM (beforeEdit): o quoteId do formulário não escolhe mais a chave (R3-3)",
    "orcamentos/removeItemAction": "chave decidida DENTRO da trava pelo orçamento DO ITEM (beforeEdit): o quoteId do formulário não escolhe mais a chave (R3-3)",
    "orcamentos/termsAction": "chave decidida DENTRO da trava do orçamento (beforeEdit), antes de qualquer gravação das condições (R3-3/R3-8)",
  };
  it("a reautenticação é a PRIMEIRA espera da action (antes de qualquer serviço), salvo as exceções com motivo", () => {
    const fora = stepUpActions().filter(({ dir, name, id }) => {
      if (STEP_UP_NOT_FIRST[id]) return false;
      const body = code(actionBody(join(ADMIN, ...dir.split("/"), "actions.ts"), name));
      const cb = body.indexOf("runAdminAction(async");
      const first = /\bawait\s+([\w.]+)\(/.exec(body.slice(cb < 0 ? 0 : cb + "runAdminAction(async".length));
      return first?.[1] !== "requireStepUp";
    });
    expect(fora.map((a) => a.id), "actions em que algo roda antes da reautenticação").toEqual([]);
    for (const [id, motivo] of Object.entries(STEP_UP_NOT_FIRST)) expect(motivo.length, id).toBeGreaterThan(20);
  });

  it("chave financeira, de acesso, da loja, de cliente ou COM EFEITO EM DINHEIRO sem reautenticação tem o motivo escrito (`stepUpExempt`)", () => {
    // 2ª revisão do #69 (N-3): também pelo EFEITO — `money` diferente de "Nenhum…" (o kit e a categoria mudavam o preço sem código)
    const semMotivo = Object.entries(ADMIN_ACTIONS as Record<string, { cls: string; money: string; stepUp?: true; stepUpExempt?: string }>)
      .filter(([k, d]) => !d.stepUp && (d.cls === "financial" || /^(access|store|customer)\./.test(k) || !/^nenhum/i.test(d.money.trim())))
      .filter(([, d]) => !d.stepUpExempt || d.stepUpExempt.trim().length < 15)
      .map(([k]) => k);
    expect(semMotivo, "chaves sensíveis sem `stepUp` e sem `stepUpExempt`").toEqual([]);
  });

  it("POR FORMULÁRIO: todo <form action={actionSempreCrítica}> tem o campo do código dentro dele (ou o componente recebe a prop stepUp)", () => {
    const screens = [...walk(ADMIN), ...walk(join("src", "components", "admin"))].filter((f) => f.endsWith(".tsx"));
    const semCampo: string[] = [];
    // só as actions em que TODA chave pede o código; as mistas (ex.: status do orçamento — só "enviar" pede) ficam com a checagem por arquivo
    const always = stepUpActions().filter(({ id }) => (ACTION_IMPACT[id as keyof typeof ACTION_IMPACT] as readonly string[]).every((k) => STEP_UP_KEYS.includes(k)));
    expect(always.length).toBeGreaterThan(15);
    for (const { name } of always) {
      for (const f of screens) {
        const src = code(read(f));
        for (const m of src.matchAll(new RegExp(`\\baction=\\{${name}\\}`, "g"))) {
          const start = src.lastIndexOf("<", m.index);
          const tag = /^<([\w.]+)/.exec(src.slice(start))?.[1] ?? "";
          // o elemento inteiro: até o fechamento dele (`</form>`, `</OpsAction>`…) — ou só a tag, se ela se fecha sozinha (`<X … />`)
          const close = src.indexOf("/>", m.index); const nextOpen = src.indexOf("<", m.index + 1);
          const selfClosing = close >= 0 && (nextOpen < 0 || close < nextOpen);
          const end = selfClosing ? close + 2 : src.indexOf(`</${tag}>`, m.index);
          const scope = src.slice(start, end < 0 ? undefined : end);
          if (!/<StepUpField\b/.test(scope) && !/\bstepUp=\{/.test(scope)) semCampo.push(`${f.split(sep).slice(-3).join("/")} → ${name}`);
        }
      }
    }
    expect(semCampo, "formulários de ação crítica sem o campo do código").toEqual([]);
  });

  /** Formulário de action MISTA sem o campo: só onde a chave daquele formulário não pede o código (o marcador identifica qual). */
  const MIXED_FORM_WITHOUT_FIELD: { where: string; marker: string; motivo: string }[] = [
    { where: "orcamentos/[id]/page.tsx → statusAction", marker: 'value="rejected"', motivo: "recusar o orçamento (quote.reject, quote.reject_accepted) não pede o código; o formulário de enviar tem o campo" },
  ];
  it("POR FORMULÁRIO, actions MISTAS: todo formulário tem o campo do código, salvo exceção com motivo (achado C-1 das capturas do #69)", () => {
    const screens = [...walk(ADMIN), ...walk(join("src", "components", "admin"))].filter((f) => f.endsWith(".tsx"));
    const semCampo: string[] = [];
    const mixed = stepUpActions().filter(({ id }) => !(ACTION_IMPACT[id as keyof typeof ACTION_IMPACT] as readonly string[]).every((k) => STEP_UP_KEYS.includes(k)));
    expect(mixed.map((a) => a.name)).toEqual(expect.arrayContaining(["addItemAction", "updateItemAction", "removeItemAction", "termsAction", "statusAction"]));
    for (const { name } of mixed) {
      for (const f of screens) {
        const src = code(read(f));
        for (const m of src.matchAll(new RegExp(`\\baction=\\{${name}\\}`, "g"))) {
          const start = src.lastIndexOf("<", m.index);
          const tag = /^<([\w.]+)/.exec(src.slice(start))?.[1] ?? "";
          const end = src.indexOf(`</${tag}>`, m.index);
          const scope = src.slice(start, end < 0 ? undefined : end);
          if (/<StepUpField\b/.test(scope) || /\bstepUp=\{/.test(scope)) continue;
          const where = `${f.split(sep).slice(-3).join("/")} → ${name}`;
          if (MIXED_FORM_WITHOUT_FIELD.some((x) => x.where === where && scope.includes(x.marker))) continue;
          semCampo.push(where);
        }
      }
    }
    expect(semCampo, "formulários de action mista sem o campo do código (e sem exceção escrita)").toEqual([]);
    for (const x of MIXED_FORM_WITHOUT_FIELD) expect(x.motivo.length, x.where).toBeGreaterThan(20);
  });

  it("orçamento: nenhum aviso de impacto fixa `quote.edit` — enviado mostra `quote.edit_sent` (pede o código) (achado C-2)", () => {
    const page = read(join(ADMIN, "orcamentos", "[id]", "page.tsx"));
    const fixos = page.split("\n").filter((l) => /<ImpactPanel action="quote\.edit"/.test(l)).map((l) => l.trim().slice(0, 110));
    expect(fixos, "avisos de impacto com `quote.edit` fixo").toEqual([]);
    expect([...page.matchAll(/q\.status === "sent" \? "quote\.edit_sent" : "quote\.edit"/g)].length, "Itens e Condições").toBeGreaterThanOrEqual(2);
  });

  it("toda tela que liga uma action crítica mostra o campo do código (direto ou pela prop stepUp do formulário)", () => {
    const screens = [...walk(ADMIN), ...walk(join("src", "components", "admin"))].filter((f) => f.endsWith(".tsx"));
    const semCampo: string[] = [];
    for (const { name } of stepUpActions()) {
      for (const f of screens) {
        const code = read(f).split("\n").filter((l) => !l.startsWith("import ")).join("\n");
        if (!new RegExp(`\\b${name}\\b`).test(code)) continue;
        if (!/<StepUpField\b/.test(code) && !/\bstepUp=\{/.test(code)) semCampo.push(`${f.split(sep).slice(-3).join("/")} → ${name}`);
      }
    }
    expect(semCampo, "telas com action crítica e sem o campo do código").toEqual([]);
    // quem recebe a prop `stepUp` desenha o campo
    const recebem = screens.filter((f) => !f.endsWith("step-up-field.tsx") && /\bstepUp\??:\s*StepUpView\b/.test(read(f)));
    expect(recebem.length).toBeGreaterThan(0);
    for (const f of recebem) expect(read(f), f).toMatch(/<StepUpField\b/);
  });

  it("o painel de impacto avisa que a ação pede o código", () => {
    expect(read(join("src", "components", "admin", "impact-panel.tsx"))).toMatch(/stepUp/);
  });
});

describe("sessão do painel sempre do servidor", () => {
  it("currentUser e o middleware usam resolveAdminSession (nunca só o JWT ou o loadSessionUser direto)", () => {
    const auth = read(join("src", "lib", "auth.ts"));
    const current = auth.slice(auth.indexOf("export async function currentUser"));
    expect(current.slice(0, current.indexOf("\n}"))).toMatch(/resolveAdminSession\(/);
    expect(current.slice(0, current.indexOf("\n}"))).not.toMatch(/loadSessionUser\(/);
    expect(read(join("src", "middleware.ts"))).toMatch(/resolveAdminSession\(/);
  });
  it("o Auth.js só aceita o bilhete de uso único (o endpoint público não recebe mais e-mail e senha)", () => {
    const auth = read(join("src", "lib", "auth.ts"));
    expect(auth).toMatch(/credentials:\s*\{\s*ticket:\s*\{\}\s*\}/);
    expect(auth).toMatch(/consumeLoginTicket\(/);
    expect(auth).not.toMatch(/loginWithCredentials\(/);
  });
});
