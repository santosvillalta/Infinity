import { describe, expect, it } from "vitest";
import {
  DRAFT_PREFIX, DRAFT_TTL_MS, clearAllDrafts, createDraftController, draftKey, draftTimeLabel, filterDraftFields, isDraftableField, isSensitiveName, purgeExpired, readDraft,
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
    createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 }).save({ a: LONGO });
    const c = createDraftController({ storage: s, userId: "u-1", scope: "/s", now: () => T0 + HORA });
    const { recover } = c.start({ a: "versão antiga do servidor" }, "");
    expect(recover).toEqual({ savedAt: T0, failedAt: null, fields: { a: LONGO } });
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
