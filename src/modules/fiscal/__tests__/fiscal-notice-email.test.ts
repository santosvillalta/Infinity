/**
 * Aviso ao dono a cada declaração ou revogação da nota fiscal à mão (S-3 do #88; docs/05-seguranca/ALERTA_NF_A_MAO_EMAIL.md) — o E-MAIL (puro):
 * o que leva, o que nunca leva, tudo escapado, uma linha por dado vindo do registro, link só do próprio site.
 */
import { describe, expect, it } from "vitest";
import { buildFiscalNoticeEmail } from "../fiscal-notice-email";
import { buildBrand } from "@/modules/notifications/email-layout";

const BASE = "https://loja.exemplo.com";
const AT = new Date("2026-10-18T15:00:00Z");                      // 12:00 em Brasília
const origem = { terminal: true, maquina: "srv-loja", usuarioSistema: "deploy" };
const mail = (o: Partial<Parameters<typeof buildFiscalNoticeEmail>[0]> = {}) =>
  buildFiscalNoticeEmail({ kind: "declared", by: "Eduardo (dono)", origem, at: AT, base: BASE, brand: buildBrand({}, BASE), ...o });

describe("declarada: a trava fiscal foi LIBERADA", () => {
  it("assunto, quando, responsável, como foi confirmada, máquina e usuário; o que fazer vem ANTES do 'só informativo'", () => {
    const e = mail();
    expect(e.subject).toBe("Alerta de segurança: a nota fiscal à mão foi declarada");
    expect(e.text).toContain("18/10/2026 12:00");
    // V-50: o Status da loja só muda para "Pronto" depois das duas linhas no .env e do reinício; o e-mail não diz "libera" como se já estivesse aberto
    expect(e.text).toMatch(/só passa a "Pronto" no Status da loja depois de as duas linhas irem para a configuração do servidor e o app reiniciar/);
    expect(e.text).not.toMatch(/Isso libera a trava/);
    expect(e.text).toMatch(/Responsável informado[^\n]*Eduardo \(dono\)/);
    expect(e.text).toMatch(/digitada num terminal/);
    expect(e.text).toMatch(/Máquina[^\n]*srv…ja/);                    // o nome inteiro fica só na auditoria (o e-mail vai a um provedor fora do país)
    expect(e.text).toMatch(/Usuário do sistema[^\n]*de…oy/);
    expect(e.text).not.toMatch(/srv-loja|deploy/);
    expect(e.text).toMatch(/Se não foi você[\s\S]*só informativo/);
    expect(e.text).not.toMatch(/Motivo/);
  });
  it("o botão abre o Status da loja (link do próprio site)", () => {
    const e = mail();
    expect(e.html).toContain(`href="${BASE}/admin/status"`);
    expect(e.html).toContain("Ver o Status da loja");
  });
});

describe("revogada: a trava fiscal VOLTOU a travar", () => {
  it("assunto, 'Falta configurar', motivo quando foi dito (e só então)", () => {
    const e = mail({ kind: "revoked", reason: "contador pediu NF-e automática" });
    expect(e.subject).toBe("Alerta de segurança: a nota fiscal à mão foi revogada (trava fiscal voltou)");
    expect(e.text).toMatch(/Falta configurar/);
    expect(e.text).toMatch(/Motivo[^\n]*contador pediu NF-e automática/);
    expect(e.text).toMatch(/Se não foi você[\s\S]*só informativo/);
    expect(mail({ kind: "revoked" }).text).not.toMatch(/Motivo/);
    expect(mail({ kind: "revoked", reason: "   " }).text).not.toMatch(/Motivo/);
  });
});

describe("o que vem do registro é texto de fora: uma linha, curto e escapado", () => {
  it("HTML, quebra de linha, direção de texto e texto enorme não passam", () => {
    const RTL = String.fromCharCode(0x202e); const LSEP = String.fromCharCode(0x2028);          // direção de texto e separador de linha Unicode
    const hostile = `<img src=x onerror=alert(1)>\nSegunda linha${RTL}${LSEP}<script>x</script>`;
    const e = mail({ kind: "revoked", by: hostile, reason: hostile.repeat(10), origem: { terminal: true, maquina: "m".repeat(500), usuarioSistema: hostile } });
    expect(e.html).not.toContain("<img src=x");                        // virou texto escapado (&lt;img …), nunca tag (o <img> da marca é outro)
    expect(e.html).not.toContain("<script");
    expect(e.html + e.text).not.toContain(RTL);
    expect(e.html + e.text).not.toContain(LSEP);
    expect(e.text).not.toMatch(/m{60}/);                              // a máquina foi cortada
    for (const line of e.text.split("\n")) expect(line.length, line.slice(0, 40)).toBeLessThan(400);
    expect(e.html + e.text).not.toMatch(/undefined|\[object|\bNaN\b/);
  });
  it("só link do próprio site; nenhum segredo, valor ou contato de Empresa", () => {
    const brand = buildBrand({ name: "Infinity Technology", whatsappUrl: "https://wa.me/5521933334444", whatsappDigits: "21933334444", email: "contato@exemplo.com" }, BASE);
    const e = mail({ brand });
    for (const l of [...e.html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => m[1]!)) expect(l.startsWith(BASE), l).toBe(true);
    expect(e.html + e.text).not.toMatch(/wa\.me|mailto:|21933334444|contato@exemplo\.com|password|hash|token|secret|segredo/i);
  });
  it("B-3: invisível que o Unicode não classifica como controle (Hangul filler, tags) não passa; B-4: endereço de fora no texto livre não vira link", () => {
    const FILL = String.fromCharCode(0x3164); const TAG = String.fromCodePoint(0xe0041);
    const e = mail({ kind: "revoked", reason: `contador${FILL}${TAG} veja https://site-falso.example/pagar e http://outro.example` });
    expect(e.html + e.text).not.toContain(FILL);
    expect(e.html + e.text).not.toContain(TAG);
    expect(e.html + e.text).not.toMatch(/https?:\/\/(site-falso|outro)/);
    const w = mail({ kind: "revoked", reason: "veja www.site-falso.example e pague em site.example.com", by: "Maria www.golpe.com" });   // "www." e domínios soltos também viram link em Gmail/Outlook
    expect(w.html + w.text).not.toMatch(/www\.|site-falso\.example|site\.example\.com|golpe\.com/);
    expect(e.text).toMatch(/Motivo[^\n]*contador/);
  });
  it("B-5: o texto só afirma o que o código sabe (um terminal, numa máquina com acesso ao banco), sem 'do servidor'", () => {
    const e = mail();
    expect(e.text).toMatch(/digitada num terminal \(veja a máquina abaixo\)/);
    expect(e.text).not.toMatch(/terminal do servidor|registrou no servidor/);
  });
  it("sem terminal (ensaio) o texto diz isso; nunca finge que foi digitado", () => {
    expect(mail({ origem: { terminal: false, maquina: "m", usuarioSistema: "u" } }).text).toMatch(/sem terminal/);
  });
});
