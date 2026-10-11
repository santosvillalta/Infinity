/**
 * B-10 — painel do orçamento: o botão "Avisar pelo WhatsApp" usa o link PRONTO (`quoteWhatsappNotice`, testado à parte) e só
 * aparece com o orçamento ENVIADO; a situação do aviso por e-mail aparece; o histórico tem os rótulos novos.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { historyLabel } from "../../src/app/(admin)/admin/orcamentos/labels";

const page = readFileSync("src/app/(admin)/admin/orcamentos/[id]/page.tsx", "utf8");

describe("painel do orçamento × aviso ao cliente", () => {
  it("o botão do WhatsApp vem de quoteWhatsappNotice e só existe com o orçamento enviado; abre em nova aba sem passar a página", () => {
    expect(page).toMatch(/quoteWhatsappNotice\(/);
    expect(page).toMatch(/q\.status === "sent" && <div[^>]*data-testid="aviso-cliente"/);
    expect(page).toMatch(/href=\{wa\.href\} target="_blank" rel="noopener noreferrer"/);
    expect(page).toContain("Avisar pelo WhatsApp");
    expect(page).toContain("telefone não reconhecido para WhatsApp");
  });
  it("mostra a situação do aviso por e-mail (enviado, falhou, não registrado)", () => {
    expect(page).toMatch(/q\.notice\.state === "failed"/);
    expect(page).toMatch(/q\.notice\.state === "sent"/);
  });
  it("histórico: rótulos do aviso", () => {
    expect(historyLabel("email.sent.quote_notice")).toBe("Aviso por e-mail enviado ao cliente");
    expect(historyLabel("email.failed")).toBe("Falha no aviso por e-mail");
  });
});
