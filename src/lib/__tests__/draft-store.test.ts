import { afterEach, describe, expect, it } from "vitest";
import {
  DRAFT_PREFIX, DRAFT_TTL_MS, clearAllDrafts, createDraftController, draftKey, draftTimeLabel, filterDraftFields, isDraftableField, isSensitiveName, purgeExpired, readDraft,
  SIGNOUT_KEY, _resetRevokedForTests, announceSignOut, clearDraftsOfOthers, draftsRevoked, fingerprint, hasPersonData, settleSubmitted,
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
    expect(recover).toEqual({ savedAt: T0, failedAt: null, stale: false, fields: { a: LONGO } });
    expect(s.length).toBe(1);                      // continua guardado até a pessoa decidir
  });
  it("se o servidor já tem o mesmo texto, não há o que recuperar e a entrada some", () => {
    const s = memory();
    createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 }).save({ a: LONGO });
    const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 + 1000 });
    expect(c.start({ a: LONGO }, "").recover).toBeNull();
    expect(s.length).toBe(0);
  });
  it("envio que voltou com `?msg=` (ou `?ok=`) foi salvo: apaga; `?erro=` marca \"não deu certo\"", () => {
    const mk = () => {
      const s = memory();
      const a = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 });
      a.start({ a: "antigo" }, ""); a.submit({ a: LONGO });
      return s;
    };
    const ok = mk();
    expect(createDraftController({ storage: ok, userId: "u-1", scope: "/s", now: () => T0 + 5000 }).start({ a: "antigo" }, "?msg=Pol%C3%ADtica+salva").recover).toBeNull();
    expect(ok.length).toBe(0);
    const ok2 = mk();
    expect(createDraftController({ storage: ok2, userId: "u-1", scope: "/s", now: () => T0 + 5000 }).start({ a: "antigo" }, "?ok=1").recover).toBeNull();
    const erro = mk();
    const r = createDraftController({ storage: erro, userId: "u-1", scope: "/s", now: () => T0 + 5000 }).start({ a: "antigo" }, "?erro=Sess%C3%A3o+vencida").recover;
    expect(r?.fields.a).toBe(LONGO);
    expect(r?.failedAt).toBe(T0);
    const incerto = mk();   // sem aviso nenhum na volta: não sabemos se salvou; não afirma "não deu certo"
    expect(createDraftController({ storage: incerto, userId: "u-1", scope: "/s", now: () => T0 + 5000 }).start({ a: "antigo" }, "").recover?.failedAt).toBeNull();
  });
  it("erro de envio na própria tela marca o rascunho como \"não deu certo\"", () => {
    const s = memory(); const key = draftKey("u-1", "/s")!;
    const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 });
    c.start({ a: "antigo" }, ""); c.submit({ a: LONGO });
    const c2 = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 + 2000 });
    c2.start({ a: "antigo" }, ""); c2.failed();
    expect(readDraft(s, key, T0 + 3000)?.failedAt).toBe(T0 + 2000);
  });
  it("descartar apaga", () => {
    const s = memory(); const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 });
    c.start({ a: "x" }, ""); c.save({ a: LONGO }); c.discard(); expect(s.length).toBe(0);
  });
});

describe("oferta aberta: digitar não apaga o texto que ainda pode voltar", () => {
  const guardado = () => {
    const s = memory();
    createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 }).save({ a: LONGO });
    return s;
  };
  it("enquanto a oferta está aberta nada é gravado nem apagado (nem texto igual ao do servidor, nem texto novo)", () => {
    const s = guardado();
    const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 + 1000 });
    expect(c.start({ a: "antigo" }, "").recover).not.toBeNull();
    c.save({ a: "antigo" });                // a tela abriu e nada mudou: o rascunho antigo fica
    expect(s.length).toBe(1);
    c.save({ a: "comecei a digitar outra coisa" });
    c.submit({ a: "comecei a digitar outra coisa" });
    expect(JSON.parse(Object.values(s.dump())[0]).fields.a).toBe(LONGO);
  });
  it("depois de aceitar a oferta a gravação volta; descartar apaga; salvar com sucesso apaga mesmo sem decidir", () => {
    const s = guardado();
    const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 + 1000 });
    c.start({ a: "antigo" }, ""); c.accepted();
    c.save({ a: LONGO + " mais um pouco" });
    expect(JSON.parse(Object.values(s.dump())[0]).fields.a).toContain("mais um pouco");
    const s2 = guardado(); const c2 = createDraftController({ storage: s2, userId: "u-1", scope: "/s", now: () => T0 + 1000 });
    c2.start({ a: "antigo" }, ""); c2.discard(); expect(s2.length).toBe(0); expect(c2.offering).toBe(false);
    const s3 = guardado(); const c3 = createDraftController({ storage: s3, userId: "u-1", scope: "/s", now: () => T0 + 1000 });
    c3.start({ a: "antigo" }, ""); c3.succeeded({ a: "outro texto salvo" }); expect(s3.length).toBe(0);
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

/** r284 (revisão do #278): promessas que o texto da tela faz e o código tem de cumprir. */
describe("r284 M2 — enviado e confirmado pelo servidor: o rascunho some (e se falhou, fica)", () => {
  const mk = (st: ReturnType<typeof memory>, escopo: string, now = () => T0) => createDraftController({ storage: st, userId: "u1", scope: escopo, now });
  it("settleSubmitted(ok) apaga só os rascunhos DESTA pessoa enviados há pouco; os de outra pessoa e os não enviados ficam", () => {
    const st = memory();
    const a = mk(st, "/admin/politicas#politica-a"); a.start({ text: "velho" }, ""); a.submit({ text: LONGO });
    const b = mk(st, "/admin/politicas#politica-b"); b.start({ text: "velho" }, ""); b.save({ text: LONGO });
    const o = createDraftController({ storage: st, userId: "u2", scope: "/admin/politicas#politica-a", now: () => T0 }); o.start({ text: "velho" }, ""); o.submit({ text: LONGO });
    expect(settleSubmitted(st, "u1", "ok", T0 + 1000)).toBe(1);
    expect(Object.keys(st.dump()).sort()).toEqual([`${DRAFT_PREFIX}u1:/admin/politicas#politica-b`, `${DRAFT_PREFIX}u2:/admin/politicas#politica-a`].sort());
  });
  it("envio antigo (mais de 5 minutos) não é apagado por uma mensagem de sucesso de outra ação", () => {
    const st = memory(); const a = mk(st, "/x#f"); a.start({ t: "v" }, ""); a.submit({ t: LONGO });
    expect(settleSubmitted(st, "u1", "ok", T0 + 6 * 60_000)).toBe(0);
    expect(Object.keys(st.dump())).toHaveLength(1);
  });
  it("settleSubmitted(fail) mantém o texto e marca 'não deu certo'; a oferta depois diz isso", () => {
    const st = memory(); const a = mk(st, "/x#f"); a.start({ t: "v" }, ""); a.submit({ t: LONGO });
    expect(settleSubmitted(st, "u1", "fail", T0 + 2000)).toBe(1);
    const e = readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0 + 3000);
    expect(e?.fields.t).toBe(LONGO); expect(e?.failedAt).toBe(T0 + 2000); expect(e?.submittedAt).toBeUndefined();
    expect(settleSubmitted(st, "u1", "ok", T0 + 4000)).toBe(0);            // já não conta como enviado: uma mensagem de sucesso de OUTRA ação não o apaga
  });
  it("sem pessoa válida ou sem armazenamento: nada acontece", () => {
    expect(settleSubmitted(null, "u1", "ok", T0)).toBe(0); expect(settleSubmitted(memory(), "u:1", "ok", T0)).toBe(0); expect(settleSubmitted(memory(), null, "ok", T0)).toBe(0);
  });
});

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

describe("r284 B1 — com a oferta aberta, o que se digita de novo não se perde nem apaga o texto antigo", () => {
  const novo = (st: ReturnType<typeof memory>) => createDraftController({ storage: st, userId: "u1", scope: "/x#f", now: () => T0 });
  it("digitar com a faixa aberta guarda em `typed` e o texto antigo continua o mesmo", () => {
    const st = memory(); const a = novo(st); a.start({ t: "servidor" }, ""); a.save({ t: LONGO });
    const b = novo(st); expect(b.start({ t: "servidor" }, "").recover?.fields.t).toBe(LONGO);
    expect(b.save({ t: "texto novo digitado com a faixa aberta" })).toBe(true);
    const e = readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0)!;
    expect(e.fields.t).toBe(LONGO); expect(e.typed?.t).toBe("texto novo digitado com a faixa aberta");
  });
  it("Descartar o antigo promove o que foi digitado depois a rascunho; sem digitação, apaga tudo", () => {
    const st = memory(); const a = novo(st); a.start({ t: "servidor" }, ""); a.save({ t: LONGO });
    const b = novo(st); b.start({ t: "servidor" }, ""); b.save({ t: "novo" }); b.discard();
    expect(readDraft(st, `${DRAFT_PREFIX}u1:/x#f`, T0)?.fields.t).toBe("novo");
    const c = novo(st); c.start({ t: "servidor" }, ""); c.discard();
    expect(Object.keys(st.dump())).toHaveLength(0);
  });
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

describe("r284 B4 — Sair em uma aba impede as outras de gravar de novo", () => {
  afterEach(_resetRevokedForTests);
  it("announceSignOut apaga tudo, deixa a marca para as outras abas e esta aba para de gravar", () => {
    const st = memory(); const c = createDraftController({ storage: st, userId: "u1", scope: "/x#f", now: () => T0 }); c.start({ t: "a" }, ""); c.save({ t: LONGO });
    announceSignOut(st);
    expect(draftsRevoked()).toBe(true);
    expect(Object.keys(st.dump())).toEqual([SIGNOUT_KEY]);                       // só a marca; nenhum texto
    expect(c.save({ t: LONGO + "mais" })).toBe(false);                            // depois de sair, digitar não grava
    expect(Object.keys(st.dump())).toEqual([SIGNOUT_KEY]);
    clearAllDrafts(st); purgeExpired(st, T0); expect(Object.keys(st.dump())).toEqual([SIGNOUT_KEY]);   // a marca não é tratada como rascunho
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
  it("não mexe na marca de Sair nem em chaves de outros assuntos", () => {
    const st = memory(); st.setItem("outra-coisa", "fica"); announceSignOut(st); com(st, "u3", "/x#f");
    clearDraftsOfOthers(st, "u9");
    expect(Object.keys(st.dump()).sort()).toEqual([SIGNOUT_KEY, "outra-coisa"].sort());
  });
});
