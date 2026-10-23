/**
 * LGPD parte 1 (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §12) — banco `_test`, código real. `next/headers` e `next/cache` são
 * substituídos por um cookie jar; a coleta (`/api/analytics`) e a escolha ("Recusar estatística") rodam como o Next as chama.
 * Prova: o cookie `infinity_stats=off` faz a coleta de navegação NÃO gravar nada; "Entendi" e "sem escolha" gravam como sempre;
 * a ação aceita só os valores da lista e apaga o cookie de sessão de estatística; e a política com `[PREENCHER` não é publicada.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

type Set = { name: string; value: string; opts: Record<string, unknown> };
const jar = new Map<string, string>();
const sets: Set[] = [];
const reqHeaders: Record<string, string> = {};
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined),
    set: (name: string, value: string, opts: Record<string, unknown> = {}) => { jar.set(name, value); sets.push({ name, value, opts }); },
    delete: (name: string) => { jar.delete(name); },
  }),
  headers: async () => new Headers({ ...reqHeaders, ...(jar.size ? { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") } : {}) }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { db, truncateAll } = await import("./setup");
const { admin, ctx, setupStore } = await import("./helpers/stage25");
const { POST } = await import("@/app/api/analytics/route");
const { setStatsChoiceAction } = await import("@/app/(storefront)/estatistica/actions");
const { updatePolicy, POLICY_FIELDS } = await import("@/modules/store-settings/store-settings.service");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128 Safari/537.36";
const choose = (choice?: string) => { const fd = new FormData(); if (choice !== undefined) fd.set("choice", choice); return setStatsChoiceAction(fd); };
/** Um product_view como o navegador manda (sendBeacon); devolve se virou linha em analytics_events. */
async function view() {
  const eventId = randomUUID();
  const req = new Request("http://localhost/api/analytics", { method: "POST", headers: { host: "localhost" }, body: JSON.stringify({ type: "product_view", eventId, productId: ctx.productId }) });
  const res = await POST(req);
  expect(res.status).toBe(204);                                   // a coleta nunca revela se aceitou
  return (await db.analyticsEvent.count({ where: { eventId } })) === 1;
}

beforeAll(async () => { await truncateAll(); await setupStore(); }, 120_000);
beforeEach(() => { jar.clear(); sets.length = 0; for (const k of Object.keys(reqHeaders)) delete reqHeaders[k]; reqHeaders["user-agent"] = UA; });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("coleta de estatística × cookie infinity_stats", () => {
  it("sem escolha: a visualização do produto é gravada (comportamento de sempre)", async () => {
    expect(await view()).toBe(true);
  });
  it("'Recusar estatística' (cookie off): NADA é gravado e nenhum cookie de sessão de estatística nasce", async () => {
    jar.set("infinity_stats", "off");
    expect(await view()).toBe(false);
    expect(jar.has("infinity_sid")).toBe(false);
  });
  it("'Entendi' (cookie seen) não recusa: grava como sempre", async () => {
    jar.set("infinity_stats", "seen");
    expect(await view()).toBe(true);
  });
  it("cookie com valor estranho vale como 'sem escolha' (grava), e Sec-GPC/DNT continuam recusando", async () => {
    jar.set("infinity_stats", "talvez");
    expect(await view()).toBe(true);
    jar.clear(); reqHeaders["sec-gpc"] = "1";
    expect(await view()).toBe(false);
    delete reqHeaders["sec-gpc"]; reqHeaders["dnt"] = "1";
    expect(await view()).toBe(false);
  });
});

describe("ação 'Recusar estatística' / 'Entendi' / 'Permitir de novo'", () => {
  it("off: grava o cookie (1 ano, httpOnly, SameSite=Lax, path /) e APAGA o cookie de sessão de estatística; depois disso a coleta não grava", async () => {
    jar.set("infinity_sid", randomUUID());
    await choose("off");
    expect(jar.get("infinity_stats")).toBe("off");
    expect(jar.has("infinity_sid")).toBe(false);
    expect(sets.find((s) => s.name === "infinity_stats")?.opts).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 365 * 24 * 3600 });
    expect(await view()).toBe(false);
  });
  it("seen ('Entendi') e on ('Permitir de novo') gravam 'seen'; permitir de novo desfaz a recusa e a coleta volta", async () => {
    await choose("off");
    await choose("on");
    expect(jar.get("infinity_stats")).toBe("seen");
    expect(await view()).toBe(true);
    jar.clear();
    await choose("seen");
    expect(jar.get("infinity_stats")).toBe("seen");
  });
  it("valor fora da lista, vazio ou ausente: NADA é gravado (cookie nem criado)", async () => {
    for (const v of ["", "OFF", "off;", "../../x", "sim", "1", "x".repeat(2000)]) await choose(v);
    await choose();
    expect(sets).toHaveLength(0);
    expect(jar.has("infinity_stats")).toBe(false);
  });
  it("clique duplo: o mesmo resultado, sem efeito colateral", async () => {
    await Promise.all([choose("off"), choose("off")]);
    expect(jar.get("infinity_stats")).toBe("off");
    expect(await view()).toBe(false);
  });
});

describe("publicar a política: nunca com campo [PREENCHER] sem preencher", () => {
  const key = "policies.privacy_html";
  const completa = "Quem somos\nA Loja Exemplo Ltda, CNPJ 12.345.678/0001-95.\n\nSeus direitos\nPeça pelo e-mail da loja com o assunto Privacidade.";
  it("texto com [PREENCHER…] (em qualquer lugar), com 'PREENCHER:' em maiúsculas (em qualquer lugar) ou com uma linha começando por 'preencher:' (maiúscula ou minúscula) é recusado e NADA é gravado nem auditado", async () => {
    const antes = await db.auditLog.count({ where: { action: "setting.updated", entityId: key } });
    for (const t of [`${completa}\n\n[PREENCHER: razão social]`, "[PREENCHER: tudo]", "Texto bom\n\n[preencher: telefone]", "a [PREENCHER b", "Texto bom\n\npreencher: telefone", "Texto bom\n\n   PREENCHER: telefone",
      // B-1 da conferência do #93: campo com os colchetes apagados no MEIO da frase (os campos são sempre em maiúsculas)
      "A loja é operada por PREENCHER: razão social, CNPJ PREENCHER: cnpj.", "Quem atende é PREENCHER : nome de quem atende."])
      await expect(updatePolicy(admin, key, t), t).rejects.toThrow(/PREENCHER/);
    expect(await db.auditLog.count({ where: { action: "setting.updated", entityId: key } })).toBe(antes);
    const row = await db.setting.findUnique({ where: { key } });
    expect(String(row?.value ?? "")).not.toMatch(/PREENCHER/i);
  });
  it("frase legítima com 'preencher:' no meio da linha NÃO é barrada (só o campo que sobrou no começo de uma linha)", async () => {
    for (const t of ["Para pedir, basta preencher: nome e e-mail.", "Texto bom\nNo formulário, preencher: o assunto Privacidade.", "Você pode preencher : o que quiser"]) {
      expect(await updatePolicy(admin, key, t), t).toEqual({ pending: false });
      expect(String((await db.setting.findUnique({ where: { key } }))?.value)).toBe(t);
    }
    await updatePolicy(admin, key, "");
  });
  it("o texto pronto de docs/07-lancamento/PRIVACIDADE_TEXTO_PARA_PUBLICAR.md: tem campos [PREENCHER] (então o painel recusa o bruto), cabe no limite, lista os destinatários e os prazos decididos e, preenchido, é aceito", async () => {
    const { readFileSync } = await import("node:fs");
    const md = readFileSync("docs/07-lancamento/PRIVACIDADE_TEXTO_PARA_PUBLICAR.md", "utf8");
    const bloco = /```text\r?\n([\s\S]*?)\r?\n```/.exec(md)?.[1] ?? "";
    expect(bloco.length).toBeGreaterThan(3000);
    expect(bloco.length).toBeLessThan(40_000);
    expect(bloco).toMatch(/\[PREENCHER/);
    await expect(updatePolicy(admin, key, bloco)).rejects.toThrow(/PREENCHER/);
    for (const quem of ["Mercado Pago", "Melhor Envio", "Resend", "ViaCEP", "Anthropic", "Estados Unidos"]) expect(bloco, quem).toContain(quem);
    for (const prazo of ["5º ano", "31/12/2031", "2 anos", "12 meses", "6 meses", "13 meses", "15 dias", "assunto \"Privacidade\"", "Recusar estatística"]) expect(bloco, prazo).toContain(prazo);
    expect(bloco).not.toMatch(/[ \t]+$/m);
    // a seção 7 só promete o que é verdade hoje (não existem ops:privacy-export nem ops:privacy-anonymize): analisar e responder em até 15 dias
    expect(bloco).not.toMatch(/apagamos ou anonimizamos|mandamos um arquivo|Exclusão:/);
    expect(bloco).toContain("analisamos e respondemos em até 15 dias, dizendo o que foi feito, o que ficou guardado, por qual motivo e até quando");
    const depois = md.slice(md.indexOf("## Para acrescentar depois"));
    expect(depois).toContain("apagamos ou anonimizamos");
    expect(depois).toContain("mandamos um arquivo com os seus dados");
    // pagamento (4 últimos dígitos do cartão) e WhatsApp (canal em que o cliente fala com a empresa e com a Meta)
    expect(bloco).toContain("os 4 últimos dígitos");
    expect(bloco).toMatch(/WhatsApp: se você falar com a gente/);
    // a data-limite do PR-L2/PR-L4 (publicação + 5 meses) está registrada onde a coordenação olha, e a data das decisões é 19/10
    expect(readFileSync("docs/00-comece-aqui/NEXT_STEPS.md", "utf8")).toMatch(/PR-L2 e PR-L4 no ar até a data de publicação da política \+ 5 meses/);
    expect(readFileSync("docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md", "utf8")).toContain("## 8. Decisões do dono (tomadas em 19/10/2026)");
    // preenchido (cada marcador trocado por um dado) vira texto aceito pelo painel
    const preenchido = bloco.replace(/\[PREENCHER:[^\]]*\]/g, "Loja Exemplo");
    expect(preenchido).not.toMatch(/\[PREENCHER/i);
    expect(await updatePolicy(admin, key, preenchido)).toEqual({ pending: false });
    await updatePolicy(admin, key, "");
  });
  it("texto completo é publicado; texto vazio volta a 'pendente'; outras políticas seguem a mesma regra", async () => {
    expect(await updatePolicy(admin, key, completa)).toEqual({ pending: false });
    expect(String((await db.setting.findUnique({ where: { key } }))?.value)).toBe(completa);
    expect(await updatePolicy(admin, key, "")).toEqual({ pending: true });
    for (const f of POLICY_FIELDS) await expect(updatePolicy(admin, f.key, "[PREENCHER: x]"), f.key).rejects.toThrow(/PREENCHER/);
  });
});
