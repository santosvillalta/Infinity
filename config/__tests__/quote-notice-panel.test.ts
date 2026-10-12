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
    expect(historyLabel("email.skipped.quote_notice")).toBe("Aviso por e-mail não enviado (consulta do site fechada)");
  });
  it("revisão do PR #55 (MÉDIA-1): \"atualizado\" vem da situação do aviso (uma fonte só), não da contagem no histórico da tela", () => {
    expect(page).toMatch(/updated: q\.notice\.updated/);
    expect(page).not.toMatch(/history\.filter\(\(h\) => h\.action === "quote\.status\.sent"\)/);
  });
  it("revisão do PR #55 (BAIXA-2): com a consulta fechada, o painel diz que o aviso não foi enviado e não oferece o WhatsApp", () => {
    expect(page).toMatch(/q\.notice\.state === "skipped"/);
    expect(page).toContain("a consulta de orçamentos do site está fechada");
    expect(page).toMatch(/q\.notice\.state === "skipped" \? null : wa\.href/);
  });
  it("revisão do PR #55 — C1 (decisão do dono, R-111): junto de \"Marcar como enviado ao cliente\", o destino do aviso para a equipe conferir com o cliente", () => {
    expect(page).toMatch(/moves\.includes\("sent"\) && quotePublicAccessOpen\(\) && <p[^>]*data-testid="aviso-destino"[^>]*>O aviso vai para <b[^>]*>\{q\.email\}<\/b> — confira com o cliente\.<\/p>/);
    expect(page.indexOf('data-testid="aviso-destino"')).toBeLessThan(page.indexOf('moves.filter((s) => s !== "rejected")'));   // antes dos botões
    expect(page).toMatch(/quoteWhatsappNotice\(\{[^}]*email: q\.email/);                                                  // WhatsApp com a máscara
  });
});

describe("revisão do PR #55 — MÉDIA-2: os textos da loja não prometem valores por e-mail (o aviso não leva valores)", () => {
  const files = ["src/app/(storefront)/orcamento/page.tsx", "src/app/(storefront)/page.tsx", "src/components/store/quote/quote-request-wizard.tsx"];
  it("nenhuma promessa de valores no e-mail", () => {
    for (const f of files) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/Receba os valores por e-mail|enviados por e-mail|Os valores chegam no e-mail|retorno com os valores por e-mail|enviar para o e-mail informado|responde por e-mail/);
    }
  });
  it("os textos novos falam do aviso e de ver os valores no site", () => {
    expect(readFileSync(files[0]!, "utf8")).toContain("Receba o aviso por e-mail");
    expect(readFileSync(files[2]!, "utf8")).toContain("Avisamos neste e-mail quando o orçamento estiver pronto.");
  });
});
