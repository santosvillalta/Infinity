import { describe, expect, it } from "vitest";
import { ISSUE_CODES, MAINTENANCE_GROUPS, UNKNOWN_ISSUE_CODE, issueByCode } from "@config/maintenance";
import { buildPayload, contactErrors, countByGroup, emptyPanel, selectUnknown, stepForField, summarize, toggleIssue, whatsappText, type WizardState } from "../wizard-model";

const base: WizardState = { issues: [], details: "", panel: { ...emptyPanel }, contact: { name: "", phone: "", email: "" }, photoCount: 0 };

describe("taxonomia de sintomas (fonte única)", () => {
  it("códigos únicos, estáveis (snake_case) e todo grupo com opções", () => {
    expect(new Set(ISSUE_CODES).size).toBe(ISSUE_CODES.length);
    for (const c of ISSUE_CODES) expect(c).toMatch(/^[a-z][a-z0-9_]{1,63}$/);
    for (const g of MAINTENANCE_GROUPS) { expect(g.issues.length).toBeGreaterThan(0); expect(g.code).toMatch(/^[a-z][a-z0-9_]{1,31}$/); }
  });
  it("tem 'não sei identificar' e o grupo de palpite de peça é secundário", () => {
    expect(issueByCode(UNKNOWN_ISSUE_CODE)?.group).toBe("other");
    expect(MAINTENANCE_GROUPS.find((g) => g.code === "component")?.secondary).toBe(true);
  });
});

describe("seleção de sintomas", () => {
  it("seleciona, seleciona vários (grupos diferentes) e remove", () => {
    let s = toggleIssue([], "image_flickering");
    s = toggleIssue(s, "color_stains");
    s = toggleIssue(s, "after_rain");
    expect(s).toEqual(["image_flickering", "color_stains", "after_rain"]);
    expect(countByGroup(s)).toEqual({ unstable: 1, colors: 1, water: 1 });
    expect(toggleIssue(s, "color_stains")).toEqual(["image_flickering", "after_rain"]);
  });
  it("código desconhecido é ignorado", () => {
    expect(toggleIssue(["image_flickering"], "placa_queimada")).toEqual(["image_flickering"]);
  });
  it("'não sei identificar' é um caminho válido, sem duplicar", () => {
    expect(selectUnknown([])).toEqual([UNKNOWN_ISSUE_CODE]);
    expect(selectUnknown([UNKNOWN_ISSUE_CODE])).toEqual([UNKNOWN_ISSUE_CODE]);
  });
});

describe("envio e revisão", () => {
  it("payload só com campos do schema; painel vazio não vai; texto aparado", () => {
    const p = buildPayload({ ...base, issues: ["unknown"], details: "  ", panel: { ...emptyPanel, pitch: " P3.9 " }, contact: { name: " Ana ", phone: "11 90000-0000", email: "a@b.co" } }, "00000000-0000-4000-8000-000000000001");
    expect(p).toEqual({ issues: ["unknown"], panel: { pitch: "P3.9" }, contact: { name: "Ana", phone: "11 90000-0000", email: "a@b.co" }, idempotencyKey: "00000000-0000-4000-8000-000000000001" });
  });
  it("resumo em linguagem simples, painel 'Não informado' quando vazio", () => {
    const s = summarize({ ...base, issues: ["image_flickering", "panel_part_dark"], photoCount: 2 });
    expect(s.issues).toEqual(["Imagem piscando", "Parte do painel apagada"]);
    expect(s.panel).toEqual(["Não informado"]);
    expect(s.photos).toBe("2 fotos");
    expect(summarize({ ...base, panel: { ...emptyPanel, pitch: "P3.9", environment: "indoor" } }).panel).toEqual(["Pitch: P3.9", "Interno (indoor)"]);
  });
  it("erro do servidor leva à etapa certa", () => {
    expect([stepForField("issues"), stepForField("panel"), stepForField("photos"), stepForField("contact"), stepForField(null)]).toEqual([1, 2, 3, 4, 4]);
  });
  it("contato: nome, telefone com DDD e e-mail", () => {
    expect(Object.keys(contactErrors({ name: "", phone: "123", email: "x" })).sort()).toEqual(["email", "name", "phone"]);
    expect(contactErrors({ name: "Ana", phone: "(11) 90000-0000", email: "a@b.co" })).toEqual({});
  });
  it("mensagem do WhatsApp só com número e sintomas — sem dados pessoais", () => {
    const t = whatsappText("42", ["image_flickering"]);
    expect(t).toBe("Olá! Enviei a solicitação de manutenção #42 pelo site. Sintomas: Imagem piscando.");
  });
});
