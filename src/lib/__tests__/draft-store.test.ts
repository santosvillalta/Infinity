import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DRAFT_PREFIX, DRAFT_TTL_MS, MAX_TEXTS, OWNER_KEY, announceSignOut, claimOwner, clearAllDrafts, clearDraftsOfOthers, clearPending, createDraftController, draftKey, draftTimeLabel, filterDraftFields,
  fingerprint, hasPersonData, isDraftableField, isSensitiveName, mayWrite, purgeExpired, readDraft, resolveSubmitted,
  type DraftStorage,
} from "../draft-store";

/** R-234 parte B: rascunho local. Tudo aqui é puro (armazenamento e relógio entram por parâmetro): o navegador só cola as peças. */
const memory = (): DraftStorage & { dump: () => Record<string, string> } => {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    key: (i) => Array.from(m.keys())[i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, v); },
    removeItem: (k) => { m.delete(k); },
    dump: () => Object.fromEntries(m),
  };
};
const T0 = Date.UTC(2026, 11, 29, 14, 0, 0);
const HORA = 60 * 60 * 1000;
const LONGO = "Módulo LED P3.9 para uso externo, com proteção contra chuva. ".repeat(4);

describe("chave: uma por pessoa e por formulário", () => {
  it("inclui a pessoa e o formulário; sem pessoa (ou id estranho) não há chave, logo nada é guardado", () => {
    expect(draftKey("u-1", "/admin/produtos/p1#produto")).toBe(`${DRAFT_PREFIX}u-1:/admin/produtos/p1#produto`);
    expect(draftKey("u-1", "/admin/produtos/p1#produto")).not.toBe(draftKey("u-2", "/admin/produtos/p1#produto"));
    expect(draftKey("", "x")).toBeNull();
    expect(draftKey(null, "x")).toBeNull();
    expect(draftKey("u:1", "x")).toBeNull();          // o separador não pode entrar no id (uma pessoa leria o rascunho de outra)
    expect(draftKey("a".repeat(65), "x")).toBeNull();
  });
});

describe("o que NUNCA vai para o navegador", () => {
  const SENSIVEIS = ["senha", "password", "newPassword", "stepUpPassword", "stepUpCode", "codigo", "code", "totp", "token", "apiKey", "api_key", "chave", "secret",
    "cpf", "cnpj", "document", "documento", "phone", "telefone", "celular", "whatsapp", "email", "e-mail", "endereco", "address", "cep", "zip", "cartao", "cardNumber", "cvv", "pix"];
  it.each(SENSIVEIS)("campo chamado %s é sensível", (n) => expect(isSensitiveName(n)).toBe(true));
  it.each(["descriptionHtml", "technicalHtml", "text", "text_hero", "seoDescription", "answer", "payload", "notes", "text_email", "text_topo", "text_cartoes"])("campo chamado %s (texto longo) pode ser guardado", (n) => expect(isSensitiveName(n)).toBe(false));

  const el = (o: Partial<{ tagName: string; type: string; name: string; id: string; draft: boolean; autocomplete: string; noDraft: boolean }>) =>
    ({ tagName: "TEXTAREA", type: "textarea", name: "x", id: "", draft: false, autocomplete: "", noDraft: false, ...o });
  it("só caixa de texto longo (textarea) ou campo marcado `data-draft` de texto simples", () => {
    expect(isDraftableField(el({ name: "descriptionHtml" }))).toBe(true);
    expect(isDraftableField(el({ tagName: "INPUT", type: "text", name: "titulo" }))).toBe(false);                 // texto curto sem a marca: não
    expect(isDraftableField(el({ tagName: "INPUT", type: "text", name: "titulo", draft: true }))).toBe(true);
    expect(isDraftableField(el({ tagName: "SELECT", type: "select-one", name: "categoryId", draft: true }))).toBe(false);
  });
  it("senha, e-mail, telefone, número, escondido e código NUNCA, nem com `data-draft`", () => {
    for (const type of ["password", "email", "tel", "number", "hidden", "file", "checkbox", "radio", "url", "date"])
      expect(isDraftableField(el({ tagName: "INPUT", type, name: "campo", draft: true }))).toBe(false);
    expect(isDraftableField(el({ name: "stepUpCode" }))).toBe(false);
    expect(isDraftableField(el({ name: "senha", draft: true }))).toBe(false);
    expect(isDraftableField(el({ name: "text", autocomplete: "one-time-code" }))).toBe(false);
    expect(isDraftableField(el({ name: "text", autocomplete: "current-password" }))).toBe(false);
    expect(isDraftableField(el({ name: "text", autocomplete: "cc-number" }))).toBe(false);
    expect(isDraftableField(el({ name: "text", noDraft: true }))).toBe(false);                                        // `data-no-draft` desliga
  });
  it("o filtro final corta o sensível, o vazio e o enorme, mesmo que o chamador erre", () => {
    const f = filterDraftFields({ descriptionHtml: LONGO, senha: "abc123", cpf: "52998224725", email: "a@b.c", vazio: "", enorme: "x".repeat(200_001), text: "ok" });
    expect(Object.keys(f).sort()).toEqual(["descriptionHtml", "text"]);
  });
  it("o que chega ao armazenamento não tem senha, CPF, e-mail nem código (varredura do texto guardado)", () => {
    const s = memory();
    const c = createDraftController({ storage: s, userId: "u-1", scope: "/admin/x#f", now: () => T0 });
    c.start({ descriptionHtml: "antigo" }, "");
    c.save({ descriptionHtml: LONGO, senha: "Segredo-123", stepUpCode: "123456", cpf: "52998224725", email: "dona@exemplo.test", phone: "11912345678" });
    const guardado = JSON.stringify(s.dump());
    for (const nao of ["Segredo-123", "123456", "52998224725", "dona@exemplo.test", "11912345678"]) expect(guardado).not.toContain(nao);
    expect(guardado).toContain("Módulo LED P3.9");
  });
});

describe("guardar, vencer em 12 horas e apagar", () => {
  it("guarda só o que mudou em relação ao que a tela mostrava, com a hora", () => {
    const s = memory(); const key = draftKey("u-1", "/admin/x#f")!;
    const c = createDraftController({ storage: s, userId: "u-1", scope: "/admin/x#f", now: () => T0 });
    c.start({ a: "um", b: "dois" }, "");
    c.save({ a: "um", b: "dois alterado" });
    const e = readDraft(s, key, T0)!;
    expect(e.fields).toEqual({ b: "dois alterado" });
    expect(e.savedAt).toBe(T0);
  });
  it("voltar ao texto original apaga o rascunho (nada a recuperar)", () => {
    const s = memory(); const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 });
    c.start({ a: "um" }, ""); c.save({ a: "mudou" }); expect(s.length).toBe(1);
    c.save({ a: "um" }); expect(s.length).toBe(0);
  });
  it("vence em 12 horas: antes disso volta, depois não e a entrada é apagada", () => {
    const s = memory(); const key = draftKey("u-1", "/s")!;
    createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 }).save({ a: LONGO });
    expect(readDraft(s, key, T0 + DRAFT_TTL_MS - 1)).not.toBeNull();
    expect(DRAFT_TTL_MS).toBe(12 * HORA);
    expect(readDraft(s, key, T0 + DRAFT_TTL_MS + 1)).toBeNull();
    expect(s.length).toBe(0);
  });
  it("`purgeExpired` limpa só os vencidos, de qualquer pessoa", () => {
    const s = memory();
    createDraftController({ storage: s, userId: "u-1", scope: "/a", now: () => T0 }).save({ a: "x1" });
    createDraftController({ storage: s, userId: "u-2", scope: "/b", now: () => T0 + 11 * HORA }).save({ a: "x2" });
    s.setItem("outra-coisa", "fica");
    purgeExpired(s, T0 + 13 * HORA);
    expect(Object.keys(s.dump()).sort()).toEqual([`${DRAFT_PREFIX}u-2:/b`, "outra-coisa"]);
  });
  it("entrada corrompida é apagada e não quebra a tela", () => {
    const s = memory(); const key = draftKey("u-1", "/s")!;
    s.setItem(key, "{não é json"); expect(readDraft(s, key, T0)).toBeNull(); expect(s.length).toBe(0);
    s.setItem(key, JSON.stringify({ v: 9, savedAt: T0, fields: {} })); expect(readDraft(s, key, T0)).toBeNull();
    s.setItem(key, JSON.stringify({ v: 1, savedAt: "ontem", fields: { a: "x" } })); expect(readDraft(s, key, T0)).toBeNull();
  });
  it("salvar com sucesso apaga o rascunho", () => {
    const s = memory(); const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 });
    c.start({ a: "um" }, ""); c.submit({ a: LONGO }); expect(s.length).toBe(1);
    c.succeeded({ a: LONGO }); expect(s.length).toBe(0);
    c.save({ a: LONGO }); expect(s.length).toBe(0);   // o que está salvo passa a ser a referência: igual a ela, nada a guardar
  });
  it("sair apaga o rascunho de todo mundo daquele navegador", () => {
    const s = memory();
    createDraftController({ storage: s, userId: "u-1", scope: "/a", now: () => T0 }).save({ a: "x1" });
    createDraftController({ storage: s, userId: "u-2", scope: "/b", now: () => T0 }).save({ a: "x2" });
    s.setItem("outra-coisa", "fica");
    clearAllDrafts(s);
    expect(Object.keys(s.dump())).toEqual(["outra-coisa"]);
  });
  it("armazenamento cheio, bloqueado ou ausente não derruba nada", () => {
    const quebrado: DraftStorage = { length: 0, key: () => null, getItem: () => { throw new Error("negado"); }, setItem: () => { throw new Error("cheio"); }, removeItem: () => { throw new Error("negado"); } };
    const c = createDraftController({ storage: quebrado, userId: "u-1", scope: "/s", now: () => T0 });
    expect(() => { c.start({ a: "um" }, ""); c.save({ a: "dois" }); c.submit({ a: "dois" }); c.succeeded({ a: "dois" }); c.discard(); }).not.toThrow();
    expect(() => createDraftController({ storage: null, userId: "u-1", scope: "/s", now: () => T0 }).save({ a: "dois" })).not.toThrow();
    expect(() => clearAllDrafts(quebrado)).not.toThrow();
    expect(() => purgeExpired(quebrado, T0)).not.toThrow();
  });
});

describe("uma pessoa nunca vê o rascunho de outra no mesmo computador", () => {
  it("o rascunho de u-1 não aparece para u-2, nem com o mesmo formulário e o mesmo endereço", () => {
    const s = memory();
    const a = createDraftController({ storage: s, userId: "u-1", scope: "/admin/politicas#frete", now: () => T0 });
    a.start({ text: "versão do servidor" }, ""); a.save({ text: LONGO });
    const b = createDraftController({ storage: s, userId: "u-2", scope: "/admin/politicas#frete", now: () => T0 + 1000 });
    expect(b.start({ text: "versão do servidor" }, "").recover).toBeNull();
    const a2 = createDraftController({ storage: s, userId: "u-1", scope: "/admin/politicas#frete", now: () => T0 + 1000 });
    expect(a2.start({ text: "versão do servidor" }, "").recover?.fields.text).toBe(LONGO);
  });
  it("sem pessoa identificada, nada é guardado nem lido", () => {
    const s = memory();
    const c = createDraftController({ storage: s, userId: null, scope: "/s", now: () => T0 });
    c.start({ a: "um" }, ""); c.save({ a: "dois" }); c.submit({ a: "dois" });
    expect(s.length).toBe(0);
    expect(c.start({ a: "um" }, "").recover).toBeNull();
  });
});
describe("ao voltar: oferece, nunca restaura sozinho", () => {
  it("devolve o rascunho para a tela OFERECER; o controlador não aplica nada", () => {
    const s = memory();
    const w = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 }); w.start({ a: "versão antiga do servidor" }, ""); w.save({ a: LONGO });
    const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 + HORA });
    const { recover } = c.start({ a: "versão antiga do servidor" }, "");
    expect(recover).toEqual({ id: expect.any(String), savedAt: T0, failedAt: null, stale: false, fields: { a: LONGO } });
    expect(s.length).toBe(1);                      // continua guardado até a pessoa decidir
  });
  it("se o servidor já tem o mesmo texto, não há o que recuperar e a entrada some", () => {
    const s = memory();
    createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 }).save({ a: LONGO });
    const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 + 1000 });
    expect(c.start({ a: LONGO }, "").recover).toBeNull();
    expect(s.length).toBe(0);
  });
  it("envio que voltou com `?msg=` (ou `?ok=`) foi salvo: o texto ENVIADO some; `?erro=` marca \"não deu certo\"", () => {
    const mk = () => {
      const s = memory(); const aba = memory();
      const a = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0, session: aba });
      a.start({ a: "antigo" }, ""); a.submit({ a: LONGO });
      return { s, aba };
    };
    const volta = (x: { s: DraftStorage; aba: DraftStorage }, q: string) => createDraftController({ storage: x.s, userId: "u-1", scope: "/s", now: () => T0 + 5000, session: x.aba }).start({ a: "antigo" }, q).recover;
    const ok = mk(); expect(volta(ok, "?msg=Pol%C3%ADtica+salva")).toBeNull(); expect(ok.s.length).toBe(0);
    const ok2 = mk(); expect(volta(ok2, "?ok=1")).toBeNull();
    const erro = mk(); const r = volta(erro, "?erro=Sess%C3%A3o+vencida");
    expect(r?.fields.a).toBe(LONGO); expect(r?.failedAt).toBe(T0 + 5000);
    const incerto = mk();   // sem aviso nenhum na volta: não sabemos se salvou; não afirma "não deu certo"
    expect(volta(incerto, "")?.failedAt).toBeNull();
  });
  it("erro de envio na própria tela marca SÓ o texto enviado como \"não deu certo\"", () => {
    const s = memory(); const key = draftKey("u-1", "/s")!;
    const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 });
    c.start({ a: "antigo" }, ""); c.submit({ a: LONGO }); c.failed();
    expect(readDraft(s, key, T0 + 3000)?.failedAt).toBe(T0);
  });
  it("descartar apaga o texto oferecido", () => {
    const s = memory();
    createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 }).save({ a: LONGO });
    const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 + 1000 });
    expect(c.start({ a: "antigo" }, "").recover).not.toBeNull(); c.discard(); expect(s.length).toBe(0); expect(c.offer()).toBeNull();
  });
});

describe("hora mostrada na faixa", () => {
  it("mesmo dia só a hora; dia anterior diz \"ontem\"", () => {
    const agora = new Date(2026, 11, 29, 14, 40).getTime();
    expect(draftTimeLabel(new Date(2026, 11, 29, 14, 32).getTime(), agora)).toBe("14:32");
    expect(draftTimeLabel(new Date(2026, 11, 29, 9, 5).getTime(), agora)).toBe("09:05");
    expect(draftTimeLabel(new Date(2026, 11, 28, 23, 50).getTime(), agora)).toBe("ontem às 23:50");
  });
});

/**
 * r286 (reconferência do #278): UMA regra. O texto guardado só some por salvar com sucesso AQUELE texto, Descartar AQUELE texto, Sair, 12 h ou outra pessoa entrar.
 * Cada caso abaixo é do revisor (M1, M2, M3, B1, B2, B3, B4) e falha no código de antes.
 */
describe("r286 M1 — o envio leva a própria identidade: a resposta de outra tela não apaga o texto que falhou", () => {
  const mk = (st: DraftStorage, aba: DraftStorage, escopo: string, u = "u1", now = T0) => createDraftController({ storage: st, userId: u, scope: escopo, now: () => now, session: aba });
  it("P1: o produto falhou (tela de erro), depois um parceiro foi criado com sucesso → o texto do produto continua", () => {
    const st = memory(); const aba = memory();
    const produto = mk(st, aba, "/admin/produtos/p1#produto-editar"); produto.start({ d: "texto do banco" }, ""); produto.submit({ d: LONGO });
    clearPending(aba);                                                    // a tela de erro abriu: a resposta ao envio do produto é desconhecida
    const parceiro = mk(st, aba, "/admin/parceiros/novo#parceiro-novo", "u1", T0 + 60_000); parceiro.start({ n: "" }, ""); parceiro.submit({ n: LONGO });
    expect(resolveSubmitted(st, aba, "u1", "?msg=Parceiro+criado", T0 + 61_000)).toBe("ok");
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/admin/produtos/p1#produto-editar`, T0 + 62_000)?.fields.d).toBe(LONGO);   // o do produto fica
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/admin/parceiros/novo#parceiro-novo`, T0 + 62_000)).toBeNull();           // só o do parceiro saiu
  });
  it("sem marca de envio nesta aba, `?msg=` não apaga nada (mesmo tendo um texto recém-enviado de outra aba)", () => {
    const st = memory(); const aba = memory(); const outraAba = memory();
    const a = mk(st, outraAba, "/x#f"); a.start({ d: "v" }, ""); a.submit({ d: LONGO });
    expect(resolveSubmitted(st, aba, "u1", "?msg=ok", T0 + 1000)).toBeNull();
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + 2000)?.fields.d).toBe(LONGO);
  });
  it("a marca vale 5 minutos e só para a pessoa dela; a resposta de erro marca \"não deu certo\" só o texto enviado", () => {
    const st = memory(); const aba = memory();
    const a = mk(st, aba, "/x#f"); a.start({ d: "v" }, ""); a.submit({ d: LONGO });
    expect(resolveSubmitted(st, aba, "u2", "?msg=ok", T0 + 1000)).toBeNull();          // outra pessoa: nada
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + 2000)).not.toBeNull();
    const b = mk(st, aba, "/x#f"); b.submit({ d: LONGO + "!" });
    expect(resolveSubmitted(st, aba, "u1", "?msg=ok", T0 + 6 * 60_000)).toBeNull();    // marca velha
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + 6 * 60_000)).not.toBeNull();
    const c = mk(st, aba, "/x#f", "u1", T0 + 7 * 60_000); c.start({ d: "v" }, ""); c.submit({ d: LONGO + "?" });
    expect(resolveSubmitted(st, aba, "u1", "?erro=nao+deu", T0 + 7 * 60_000 + 500)).toBe("fail");
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + 8 * 60_000)?.failedAt).toBe(T0 + 7 * 60_000 + 500);
  });
  it("envio com sucesso apaga SÓ o texto enviado: o outro texto que a faixa oferecia continua", () => {
    const st = memory(); const aba = memory();
    createDraftController({ storage: st, userId: "u1", scope: "/x#f", now: () => T0 }).save({ d: "ANTIGO " + LONGO });
    const c = mk(st, aba, "/x#f", "u1", T0 + HORA); c.start({ d: "servidor" }, ""); c.save({ d: "NOVO " + LONGO }); c.submit({ d: "NOVO " + LONGO });
    expect(resolveSubmitted(st, aba, "u1", "?msg=salvo", T0 + HORA + 1000)).toBe("ok");
    const e = readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + HORA + 2000)!;
    expect(e.fields.d).toBe("ANTIGO " + LONGO); expect(e.older).toBeUndefined();
  });
});

describe("r286 M2/B2 — Restaurar TROCA e a faixa aberta nunca perde o que foi digitado", () => {
  const cria = (st: DraftStorage, now = T0) => createDraftController({ storage: st, userId: "u1", scope: "/x#f", now: () => now });
  const antigo = "ANTIGO " + LONGO, novo = "NOVO " + LONGO;
  it("digitar com a faixa aberta guarda o texto novo à parte; o antigo continua oferecido", () => {
    const st = memory(); cria(st).save({ t: antigo });
    const c = cria(st, T0 + HORA); expect(c.start({ t: "servidor" }, "").recover?.fields.t).toBe(antigo);
    expect(c.save({ t: novo })).toBe(true);
    const e = readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + HORA)!;
    expect(e.fields.t).toBe(novo); expect(e.older?.[0].fields.t).toBe(antigo);
    expect(c.offer()?.fields.t).toBe(antigo);                                   // a faixa segue oferecendo o antigo
    c.save({ t: "servidor" });                                                  // voltar ao texto do servidor tira só o da tela
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + HORA)?.fields.t).toBe(antigo);
  });
  it("P2: com um toque no campo, Restaurar põe o texto antigo e o que estava digitado vira a oferta (nada se perde)", () => {
    const st = memory(); cria(st).save({ t: antigo });
    const c = cria(st, T0 + HORA); c.start({ t: "servidor" }, "");
    c.save({ t: "servidorx" });                                                 // um toque: uma letra a mais
    expect(c.canOverwrite({ t: "servidorx" }, { t: antigo })).toBe(true);       // o que está na tela foi guardado
    c.accept();
    expect(c.offer()?.fields.t).toBe("servidorx");                              // o digitado passou a ser o oferecido
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + HORA)?.fields.t).toBe(antigo);   // e o antigo é o texto da tela
    c.accept();                                                                 // trocar de novo desfaz
    expect(c.offer()?.fields.t).toBe(antigo);
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + HORA)?.fields.t).toBe("servidorx");
  });
  it("sem nada digitado, Restaurar simplesmente aceita e a faixa fecha", () => {
    const st = memory(); cria(st).save({ t: antigo });
    const c = cria(st, T0 + HORA); c.start({ t: "servidor" }, ""); c.accept();
    expect(c.offer()).toBeNull(); expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + HORA)?.fields.t).toBe(antigo);
  });
  it("só recusa trocar quando o que está na tela NÃO foi guardado (não perde texto em silêncio)", () => {
    const st = memory(); cria(st).save({ t: antigo });
    const c = cria(st, T0 + HORA); c.start({ t: "servidor", text_email: "" }, "");
    expect(c.save({ text_email: "fale com ana@exemplo.com", t: "servidor" })).toBe(false);   // dado de pessoa: ficou sem guardar
    expect(c.canOverwrite({ text_email: "fale com ana@exemplo.com", t: "servidor" }, { t: antigo, text_email: "outro texto" })).toBe(false);
    expect(c.canOverwrite({ text_email: "", t: "servidor" }, { t: antigo, text_email: "outro" })).toBe(true);
  });
  it("B2: salvar o que está na tela (ou responder no guia) apaga o da tela e NÃO o que a faixa oferece", () => {
    const st = memory(); const a = cria(st); a.start({ t: "servidor" }, ""); a.save({ t: antigo });
    const c = cria(st, T0 + HORA); c.start({ t: "servidor" }, ""); expect(c.offer()?.stale).toBe(false);
    c.succeeded({ t: "servidor" });                                             // guia: respondeu "Sim" sem digitar nada
    expect(c.offer()?.fields.t).toBe(antigo); expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + HORA)?.fields.t).toBe(antigo);
    c.save({ t: novo }); c.succeeded({ t: novo });                              // digitou e salvou: some o digitado, o oferecido fica
    const e = readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + HORA)!; expect(e.fields.t).toBe(antigo); expect(e.older).toBeUndefined();
    expect(c.offer()?.stale).toBe(true);                                        // o registro mudou: a faixa avisa antes de restaurar
  });
});

describe("r286 B1 — dois textos guardados: a faixa oferece o mais novo e, depois da escolha, o outro", () => {
  const cria = (st: DraftStorage, now = T0) => createDraftController({ storage: st, userId: "u1", scope: "/x#f", now: () => now });
  const dois = () => { const st = memory(); cria(st).save({ t: "A " + LONGO }); const b = cria(st, T0 + HORA); b.start({ t: "servidor" }, ""); b.save({ t: "B " + LONGO }); return st; };
  it("voltando à tela: oferece o mais novo (B); Restaurar → oferece o outro (A); Descartar → fecha", () => {
    const st = dois(); const c = cria(st, T0 + 2 * HORA);
    expect(c.start({ t: "servidor" }, "").recover?.fields.t).toBe("B " + LONGO);
    c.accept(); expect(c.offer()?.fields.t).toBe("A " + LONGO);
    c.discard(); expect(c.offer()).toBeNull();
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + 2 * HORA)?.fields.t).toBe("B " + LONGO);   // o restaurado continua guardado (é o da tela)
  });
  it("Descartar o mais novo oferece o outro em seguida", () => {
    const st = dois(); const c = cria(st, T0 + 2 * HORA); c.start({ t: "servidor" }, "");
    c.discard(); expect(c.offer()?.fields.t).toBe("A " + LONGO);
  });
  it("cada texto vence sozinho em 12 horas; passando de 3 textos o mais velho sai (limite documentado)", () => {
    const st = dois();
    const antes = readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + 12 * HORA + 1000)!; expect(antes.older).toBeUndefined();   // A (T0) venceu às 12 h; B (T0+1h) ainda vale
    expect(antes.fields.t).toBe("B " + LONGO);
    const s2 = memory(); for (let i = 1; i <= 4; i++) { const c = cria(s2, T0 + i * 1000); c.start({ t: "servidor" }, ""); c.save({ t: `V${i} ` + LONGO }); }
    const e = readDraft(s2, `${DRAFT_PREFIX}u1:/x#f`, T0 + 5000)!; expect(MAX_TEXTS).toBe(3);
    expect([e.fields.t, ...(e.older ?? []).map((o) => o.fields.t)].map((x) => x.slice(0, 2))).toEqual(["V4", "V3", "V2"]);
  });
  it("entrada da r284 (com `typed` e `submittedAt`) ainda é lida sem quebrar", () => {
    const st = memory(); st.setItem(`${DRAFT_PREFIX}u1:/x#f`, JSON.stringify({ v: 1, savedAt: T0, fields: { t: LONGO }, typed: { t: "x" }, submittedAt: T0 }));
    expect(cria(st, T0 + 1000).start({ t: "servidor" }, "").recover?.fields.t).toBe(LONGO);
  });
});

describe("r286 M3/B3 — o dono do texto é quem está com a sessão NAQUELE momento", () => {
  const cria = (st: DraftStorage, u: string, esc = "/x#f") => createDraftController({ storage: st, userId: u, scope: esc, now: () => T0 });
  it("M3: Sair e entrar de novo (mesma aba, sem recarregar) volta a guardar", () => {
    const st = memory(); const c = cria(st, "u1"); c.start({ t: "a" }, ""); claimOwner(st, "u1");
    expect(c.save({ t: LONGO })).toBe(true);
    announceSignOut(st);
    expect(mayWrite(st, "u1")).toBe(false); expect(c.save({ t: LONGO + "!" })).toBe(false);          // depois de Sair ninguém grava, nem esta aba
    claimOwner(st, "u1");                                                                              // entrou de novo, sem recarregar
    expect(c.save({ t: LONGO + "!!" })).toBe(true);
    expect(Object.keys(st.dump()).filter((k) => k !== OWNER_KEY)).toHaveLength(1);
  });
  it("M3: as outras abas da MESMA pessoa também voltam a guardar quando ela entra de novo", () => {
    const st = memory(); const velha = cria(st, "u1"); velha.start({ t: "a" }, ""); claimOwner(st, "u1"); announceSignOut(st);
    expect(velha.save({ t: LONGO })).toBe(false); claimOwner(st, "u1"); expect(velha.save({ t: LONGO })).toBe(true);
  });
  it("B3: a sessão de A venceu, B entrou por outra aba → a aba velha (de A) não guarda mais nada, nem com o nome de A", () => {
    const st = memory(); const velha = cria(st, "uA"); velha.start({ t: "a" }, ""); claimOwner(st, "uA"); expect(velha.save({ t: "texto de A " + LONGO })).toBe(true);
    claimOwner(st, "uB"); clearDraftsOfOthers(st, "uB");                                              // B entra por outra aba
    expect(Object.keys(st.dump()).filter((k) => k !== OWNER_KEY)).toHaveLength(0);                    // o texto de A saiu
    expect(velha.save({ t: "texto escrito por B na aba velha " + LONGO })).toBe(false);
    expect(Object.keys(st.dump()).filter((k) => k !== OWNER_KEY)).toHaveLength(0);                    // nada gravado com o nome de A
    expect(mayWrite(st, "uB")).toBe(true); expect(mayWrite(st, "uA")).toBe(false);
  });
  it("primeira vez (ninguém reclamou o navegador ainda): grava; sem pessoa ou sem armazenamento, não", () => {
    const st = memory(); expect(mayWrite(st, "u1")).toBe(true); expect(mayWrite(st, null)).toBe(false); expect(mayWrite(null, "u1")).toBe(false);
  });
  it("a marca de dono não é tratada como rascunho (nem apagada por `clearDraftsOfOthers`/`purgeExpired`)", () => {
    const st = memory(); claimOwner(st, "u1"); clearDraftsOfOthers(st, "u9"); purgeExpired(st, T0 + 99 * HORA); clearAllDrafts(st);
    expect(st.getItem(OWNER_KEY)).toBe("u1");
  });
});

describe("r286 B4 — dado de pessoa: telefone e CNPJ em mais formatos, sem barrar texto comum da loja", () => {
  const PESSOA = [
    "11 91234-5678", "11 91234 5678", "(11) 91234 5678", "(11) 91234-5678", "(11)91234-5678", "11912345678", "+55 11 91234-5678", "+5511912345678",
    "(11) 3456-7890", "11 3456-7890", "11 3456 7890", "1134567890", "(11) 3456 7890",
    "12345678000195", "12.345.678/0001-95", "123.456.789-09", "12345678909", "fale com ana@exemplo.com", "Ligue 11 91234-5678 hoje", "Ligue 11 91234-5678 ",
  ];
  const LOJA = [
    "Módulo 320 x 160 mm, P3.9, 220 V", "Fita 12 V 5050 60 LEDs/m, IP65", "5050 3528 2835", "Cód. de barras 7891234567895", "Cupom válido de 12/12/2026 a 31/12/2026",
    "Preço R$ 1.299,90 em 12x", "Atendimento de segunda a sexta, das 8h às 18h", "SKU LED-5050-60 e P3.9-OUT", "Rolo de 5 m x 10 mm, 2700 K a 6500 K", "Pedido 1042 enviado",
    "Potência 14,4 W/m, 24 V, 60 LEDs", "Bivolt 127 220 V", "Garantia de 12 meses",
  ];
  it.each(PESSOA)("%s → dado de pessoa", (t) => expect(hasPersonData(t)).toBe(true));
  it.each(LOJA)("%s → texto comum da loja", (t) => expect(hasPersonData(t)).toBe(false));
  it("o campo liberado pelo nome exato (`text_email`) não guarda mais nenhum desses formatos", () => {
    for (const t of ["11 91234-5678", "11 91234 5678", "(11) 91234 5678", "1134567890", "12345678000195"]) expect(filterDraftFields({ text_email: t })).toEqual({});
    expect(filterDraftFields({ text_email: "Atendemos de segunda a sexta." })).toEqual({ text_email: "Atendemos de segunda a sexta." });
  });
  it("a expressão não usa `lookbehind` (navegador antigo recusaria a página inteira)", () => {
    const fonte = readFileSync(join(process.cwd(), "src/lib/draft-store.ts"), "utf8");
    expect(fonte).not.toMatch(/\(\?<[=!]/);
  });
});

/** r284 (revisão do #278), ainda valem. */
describe("r284 M3 — o registro mudou depois que o rascunho nasceu: avisa antes de restaurar", () => {
  const novo = (st: ReturnType<typeof memory>, baseId?: () => string | undefined) => createDraftController({ storage: st, userId: "u1", scope: "/admin/produtos/p1#produto", now: () => T0, baseId });
  it("texto mostrado pela tela mudou (outra pessoa salvou) → stale", () => {
    const st = memory(); const a = novo(st); a.start({ d: "versão 1" }, ""); a.save({ d: LONGO });
    const b = novo(st); expect(b.start({ d: "versão 2, corrigida por outra pessoa" }, "").recover?.stale).toBe(true);
  });
  it("a tela mostra o mesmo texto de quando o rascunho nasceu → não é stale", () => {
    const st = memory(); const a = novo(st); a.start({ d: "versão 1" }, ""); a.save({ d: LONGO });
    expect(novo(st).start({ d: "versão 1" }, "").recover?.stale).toBe(false);
  });
  it("guia (modo controlado): a versão do guia decide, mesmo que o conteúdo mostrado seja outro", () => {
    const st = memory(); let v = "7";
    const a = novo(st, () => v); a.start({ payload: "{}" }, ""); a.save({ payload: LONGO });
    v = "8"; expect(novo(st, () => v).start({ payload: "{ \"novo\": 1 }" }, "").recover?.stale).toBe(true);
    v = "7"; expect(novo(st, () => v).start({ payload: "{ \"novo\": 1 }" }, "").recover?.stale).toBe(false);
  });
  it("rascunho antigo, sem impressão da versão, nunca é marcado como stale (não inventa aviso)", () => {
    const st = memory(); st.setItem(`${DRAFT_PREFIX}u1:/admin/produtos/p1#produto`, JSON.stringify({ v: 1, savedAt: T0, fields: { d: LONGO } }));
    expect(novo(st).start({ d: "x" }, "").recover?.stale).toBe(false);
  });
  it("a impressão não guarda texto legível", () => { expect(fingerprint(["d"], { d: "segredo da loja" })).not.toMatch(/segredo/); });
});
describe("r284 B2 — texto de e-mail do parceiro: só esse campo, pelo nome exato, e sem dado de pessoa", () => {
  const el = (o: Partial<{ tagName: string; type: string; name: string; id: string; draft: boolean }>) => ({ tagName: "TEXTAREA", type: "textarea", name: "", id: "", ...o });
  it("name text_email com id que contém 'email' é guardado; outro campo com 'email' no id continua barrado", () => {
    expect(isDraftableField(el({ name: "text_email", id: "parceiro-text-email" }))).toBe(true);
    expect(isDraftableField(el({ name: "notas", id: "parceiro-email" }))).toBe(false);
    expect(isDraftableField(el({ name: "text_email2", id: "x" }))).toBe(false);          // nome exato, nada parecido
    expect(isDraftableField(el({ name: "email", id: "text_email" }))).toBe(false);
  });
  it.each(["escreva para joao@exemplo.com.br", "CPF 123.456.789-09", "12345678909", "CNPJ 12.345.678/0001-95", "ligue (11) 91234-5678", "+55 11 91234-5678"])("%s → dado de pessoa", (t) => expect(hasPersonData(t)).toBe(true));
  it.each(["Módulo P3.9, 640 x 640 mm, 12 V", "Atendemos de segunda a sexta, das 8 às 18 horas.", "Pedido 1042 enviado"])("%s → sem dado de pessoa", (t) => expect(hasPersonData(t)).toBe(false));
  it("texto da loja com dado de pessoa NÃO é guardado e o controlador diz qual campo ficou de fora", () => {
    const st = memory(); const c = createDraftController({ storage: st, userId: "u1", scope: "/x#f", now: () => T0 }); c.start({ text_email: "", text_topo: "" }, "");
    expect(c.save({ text_email: "fale com ana@exemplo.com", text_topo: LONGO })).toBe(true);
    expect(c.skipped).toEqual(["text_email"]);
    expect(Object.keys(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0)!.fields)).toEqual(["text_topo"]);
  });
  it("outros campos NÃO passam pela busca de dado de pessoa (descrição com e-mail da loja continua guardada)", () => {
    expect(filterDraftFields({ descriptionHtml: "Dúvidas: vendas@exemplo.com.br" })).toEqual({ descriptionHtml: "Dúvidas: vendas@exemplo.com.br" });
  });
});

describe("r284 B3 — só se promete 'guardado' quando ficou guardado", () => {
  it("save devolve verdadeiro só quando gravou: nada mudou, armazenamento cheio e sem pessoa devolvem falso", () => {
    const st = memory(); const c = createDraftController({ storage: st, userId: "u1", scope: "/x#f", now: () => T0 }); c.start({ t: "a" }, "");
    expect(c.save({ t: "a" })).toBe(false);
    expect(c.save({ t: LONGO })).toBe(true);
    const cheio: DraftStorage = { ...st, setItem: () => { throw new Error("QuotaExceededError"); } };
    const d = createDraftController({ storage: cheio, userId: "u1", scope: "/y#f", now: () => T0 }); d.start({ t: "a" }, ""); expect(d.save({ t: LONGO })).toBe(false);
    const e = createDraftController({ storage: st, userId: null, scope: "/z#f", now: () => T0 }); e.start({ t: "a" }, ""); expect(e.save({ t: LONGO })).toBe(false);
  });
});
describe("r284 M1 — sessão vencida não apaga o texto da pessoa; quem entra apaga o que não é dele", () => {
  const com = (st: ReturnType<typeof memory>, u: string, esc: string) => { const c = createDraftController({ storage: st, userId: u, scope: esc, now: () => T0 }); c.start({ t: "v" }, ""); c.save({ t: LONGO }); };
  it("a mesma pessoa entrando de novo (sessão vencida) mantém e é oferecido o texto", () => {
    const st = memory(); com(st, "u1", "/admin/politicas#a");
    expect(clearDraftsOfOthers(st, "u1")).toBe(0);
    const c = createDraftController({ storage: st, userId: "u1", scope: "/admin/politicas#a", now: () => T0 + HORA });
    expect(c.start({ t: "v" }, "").recover?.fields.t).toBe(LONGO);
  });
  it("outra pessoa entrando apaga os rascunhos que não são dela e não vê nada; os dela ficam", () => {
    const st = memory(); com(st, "u1", "/admin/politicas#a"); com(st, "u2", "/admin/politicas#b");
    expect(clearDraftsOfOthers(st, "u2")).toBe(1);
    expect(Object.keys(st.dump())).toEqual([`${DRAFT_PREFIX}u2:/admin/politicas#b`]);
    expect(createDraftController({ storage: st, userId: "u2", scope: "/admin/politicas#a", now: () => T0 }).start({ t: "v" }, "").recover).toBeNull();
  });
  it("prefixo parecido não vale: o id u1 não protege u10; sem pessoa ou sem armazenamento nada acontece", () => {
    const st = memory(); com(st, "u10", "/x#f");
    expect(clearDraftsOfOthers(st, "u1")).toBe(1);
    expect(clearDraftsOfOthers(null, "u1")).toBe(0); expect(clearDraftsOfOthers(st, null)).toBe(0); expect(clearDraftsOfOthers(st, "a:b")).toBe(0);
  });
  it("não mexe na marca de dono nem em chaves de outros assuntos", () => {
    const st = memory(); st.setItem("outra-coisa", "fica"); announceSignOut(st); claimOwner(st, "u3"); com(st, "u3", "/x#f");
    clearDraftsOfOthers(st, "u9");
    expect(Object.keys(st.dump()).sort()).toEqual([OWNER_KEY, "outra-coisa"].sort());
  });
});

/**
 * r287 (reconferência do #278): a causa comum de M1, B1 e B3 era agir sobre "o texto da tela" ou a posição na lista. Agora tudo age sobre a IDENTIDADE do texto.
 * Cada caso é do revisor (T1, T2, T3, T5, T5b, T6) e falha no código de antes.
 */
describe("r287 — identidade do texto", () => {
  const mk = (st: DraftStorage, aba: DraftStorage | null, escopo = "/x#f", now = T0, u = "u1") => createDraftController({ storage: st, userId: u, scope: escopo, now: () => now, session: aba });
  const K = `${DRAFT_PREFIX}u1:/x#f`;
  const campos = (st: DraftStorage, now = T0 + 5000) => { const e = readDraft(st, K, now); return e ? [e.fields.d, ...(e.older ?? []).map((o) => o.fields.d)] : []; };

  it("T1: enviou sem resposta, abriu a página do zero (sem ?msg), e depois outra coisa deu certo → o texto continua guardado", () => {
    const st = memory(); const aba = memory();
    const produto = mk(st, aba, "/admin/produtos/p1#produto-editar"); produto.start({ d: "banco" }, ""); produto.submit({ d: LONGO });
    expect(resolveSubmitted(st, aba, "u1", "", T0 + 30_000)).toBeNull();              // recarregou: a resposta se perdeu, a marca sai
    expect(resolveSubmitted(st, aba, "u1", "?ok=1", T0 + 40_000)).toBeNull();         // o parceiro criado depois não encontra marca
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/admin/produtos/p1#produto-editar`, T0 + 50_000)?.fields.d).toBe(LONGO);
  });
  it("T1b: qualquer outro envio de formulário (mesmo sem texto longo) apaga a marca anterior", () => {
    const st = memory(); const aba = memory();
    const produto = mk(st, aba, "/admin/produtos/p1#produto-editar"); produto.start({ d: "banco" }, ""); produto.submit({ d: LONGO });
    clearPending(aba);                                                                 // o que a tela faz em QUALQUER submit, antes de o formulário marcar o seu
    expect(resolveSubmitted(st, aba, "u1", "?msg=Parceiro+criado", T0 + 61_000)).toBeNull();
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/admin/produtos/p1#produto-editar`, T0 + 62_000)?.fields.d).toBe(LONGO);
  });
  it("T1c: recarregar a tela do produto (start sem resposta na URL) também apaga a marca", () => {
    const st = memory(); const aba = memory();
    const a = mk(st, aba); a.start({ d: "banco" }, ""); a.submit({ d: LONGO });
    const depois = mk(st, aba, "/x#f", T0 + 20_000); depois.start({ d: "banco" }, "");
    expect(resolveSubmitted(st, aba, "u1", "?msg=outra+coisa", T0 + 30_000)).toBeNull();
    expect(campos(st)).toEqual([LONGO]);
  });
  it("T2: duas abas no mesmo formulário: digitar na aba 1 não apaga o texto da aba 2", () => {
    const st = memory();
    const a1 = mk(st, memory()); a1.start({ d: "banco" }, ""); a1.save({ d: "texto da ABA 1" });
    const a2 = mk(st, memory(), "/x#f", T0 + 1000); a2.start({ d: "banco" }, ""); a2.save({ d: "texto da ABA 2" });
    expect(campos(st).sort()).toEqual(["texto da ABA 1", "texto da ABA 2"]);
    mk(st, memory(), "/x#f", T0 + 2000);                                               // (outra instância não mexe em nada)
    a1.save({ d: "texto da ABA 1!" });                                                 // mais uma letra na aba 1
    expect(campos(st).sort()).toEqual(["texto da ABA 1!", "texto da ABA 2"]);          // o da aba 2 continua
    a2.save({ d: "texto da ABA 2!" });
    expect(campos(st).sort()).toEqual(["texto da ABA 1!", "texto da ABA 2!"]);
  });
  it("T3: Descartar apaga só o texto que a faixa mostrava, nunca o que outra aba digitou depois", () => {
    const st = memory();
    mk(st, null).save({ d: "ANTIGO" });
    const a1 = mk(st, null, "/x#f", T0 + HORA); const a2 = mk(st, null, "/x#f", T0 + HORA);
    expect(a1.start({ d: "banco" }, "").recover?.fields.d).toBe("ANTIGO"); expect(a2.start({ d: "banco" }, "").recover?.fields.d).toBe("ANTIGO");
    a1.save({ d: "NOVO da aba 1" });                                                   // a aba 1 digitou: o NOVO fica no topo
    a2.discard();                                                                      // a faixa da aba 2 mostrava o ANTIGO
    expect(campos(st, T0 + HORA + 5000)).toEqual(["NOVO da aba 1"]);
    a2.discard();                                                                      // de novo, sem texto mostrado: nada some
    expect(campos(st, T0 + HORA + 5000)).toEqual(["NOVO da aba 1"]);
  });
  it("T3b: se o texto que a faixa mostrava já foi apagado por outra aba, Descartar não apaga nenhum outro", () => {
    const st = memory();
    mk(st, null).save({ d: "ANTIGO" });
    const a1 = mk(st, null, "/x#f", T0 + HORA); const a2 = mk(st, null, "/x#f", T0 + HORA);
    a1.start({ d: "banco" }, ""); a2.start({ d: "banco" }, "");
    a1.discard();                                                                      // a aba 1 já descartou o ANTIGO
    a2.save({ d: "NOVO da aba 2" });
    a2.discard();                                                                      // a faixa da aba 2 ainda falava do ANTIGO (que já não existe)
    expect(campos(st, T0 + HORA + 5000)).toEqual(["NOVO da aba 2"]);
  });
  it("T5: campo VAZIO troca direto, sem a frase; o que foi digitado e NÃO ficou guardado ainda pede o aviso", () => {
    const st = memory();
    mk(st, null).save({ d: "ANTIGO " + LONGO });
    const c = mk(st, null, "/x#f", T0 + HORA); const { recover } = c.start({ d: "banco" }, "");
    expect(c.canOverwrite({ d: "" }, recover!.fields)).toBe(true);                     // quem apagou tudo e clicou em Restaurar
    expect(c.canOverwrite({ d: "banco" }, recover!.fields)).toBe(true);                // igual ao que o servidor mostra
    expect(c.canOverwrite({ d: "Fale com ana@exemplo.com" }, recover!.fields)).toBe(false);   // não ficou guardado (nunca foi gravado)
  });
  it("T5b: Restaurar de novo (segundo clique) troca mesmo — a tela decide pelo aviso já mostrado (ver rascunho-local.test.ts)", () => {
    const st = memory();
    mk(st, null).save({ d: "ANTIGO " + LONGO });
    const c = mk(st, null, "/x#f", T0 + HORA); c.start({ d: "banco" }, "");
    expect(c.accept()).toBe(true);                                                     // trocou: o oferecido passou a ser o da tela
    expect(c.offer()).toBeNull();
    expect(campos(st, T0 + HORA + 5000)).toEqual(["ANTIGO " + LONGO]);
  });
  it("T6: o que se digita enquanto o salvamento anda continua guardado quando a resposta chega", () => {
    const st = memory();
    const c = mk(st, null); c.start({ p: "banco" }, "");
    c.save({ p: "primeira" });                                                         // enviado: "primeira"
    c.save({ p: "primeira + segunda, digitada durante o salvamento" });
    c.succeeded({ p: "primeira" }, { p: "primeira + segunda, digitada durante o salvamento" });   // a resposta chegou
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + 5000)?.fields.p).toBe("primeira + segunda, digitada durante o salvamento");
    expect(c.offer()).toBeNull();
    c.succeeded({ p: "primeira + segunda, digitada durante o salvamento" }, { p: "primeira + segunda, digitada durante o salvamento" });   // salvou também a segunda
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + 6000)).toBeNull();
  });
  it("T6b: sem a tela (desmontada), só some o texto que é exatamente o que foi enviado", () => {
    const st = memory();
    const c = mk(st, null); c.start({ p: "banco" }, ""); c.save({ p: "enviado" });
    c.succeeded({ p: "enviado" });
    expect(readDraft(st, K.replace("#f", "#f"), T0 + 5000)).toBeNull();
    const d = mk(st, null); d.start({ p: "banco" }, ""); d.save({ p: "enviado" }); d.save({ p: "enviado e mais" });
    d.succeeded({ p: "enviado" });
    expect(readDraft(st, K, T0 + 6000)?.fields.p).toBe("enviado e mais");
  });
  it("T6c: navegação — o que se digitou depois do envio e antes de a página trocar não some quando a resposta chega", () => {
    const st = memory(); const aba = memory();
    const c = mk(st, aba); c.start({ d: "banco" }, ""); c.submit({ d: "enviado" });
    c.save({ d: "enviado + digitado depois" });                                        // o último flush antes de a página trocar
    expect(resolveSubmitted(st, aba, "u1", "?msg=salvo", T0 + 2000)).toBe("ok");
    expect(campos(st)).toEqual(["enviado + digitado depois"]);
  });
  it("T6d: o envio sem mudança depois dele some normalmente (caso comum não muda)", () => {
    const st = memory(); const aba = memory();
    const c = mk(st, aba); c.start({ d: "banco" }, ""); c.submit({ d: "enviado" });
    expect(resolveSubmitted(st, aba, "u1", "?msg=salvo", T0 + 2000)).toBe("ok");
    expect(campos(st)).toEqual([]);
  });
});
