/**
 * Lote L5 (docs/03-funcionalidades/UIUX_L5_INSTITUCIONAIS_E_ERROS.md): institucionais, 404 geral e "link vencido" no molde da loja.
 * Lê o código (como os testes de tela). Só o molde muda: nenhum texto legal ou de conteúdo é escrito; o 404 geral não consulta o banco.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Arquivo que ainda não existe vira texto vazio: o teste falha na asserção (motivo certo), não na leitura. */
const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n") : "");

describe("institucionais", () => {
  const src = read("src/app/(storefront)/institucional/[slug]/page.tsx");
  it("trilha, título grande e conteúdo num cartão de leitura centralizado", () => {
    expect(src).toMatch(/aria-label="Trilha de navegação"/);
    expect(src).toMatch(/<h1 className="[^"]*text-3xl/);
    expect(src).toMatch(/mx-auto w-full max-w-3xl/);
    expect(src).toMatch(/rounded-\[1\.25rem\] border border-st-line bg-st-surface/);
  });
  it("bloco 'Ficou com alguma dúvida?': WhatsApp só com número configurado; 'Outros contatos' fora da página de Contato", () => {
    expect(src).toMatch(/Ficou com alguma dúvida\?/);
    expect(src).toMatch(/contact\.whatsappUrl && <a href=\{contact\.whatsappUrl\}/);
    expect(src).toMatch(/slug !== "contato" && <aside[\s\S]*?<Link href="\/institucional\/contato"/);    // o bloco inteiro sai da própria página de Contato
  });
  it("os textos de conteúdo continuam iguais (o aviso 'em elaboração' é do dono)", () => {
    expect(src).toContain("Este conteúdo está em elaboração. Para dúvidas sobre {page.title.toLowerCase()}, fale conosco pelos canais de contato.");
    expect(src).toContain("Mais informações sobre a empresa serão publicadas em breve.");
    expect(src).toContain('data-testid="aviso-nota-fiscal"');
    expect(src).toContain('data-testid="canal-privacidade"');
    expect(src).toMatch(/policyParagraphs\(content\)/);
  });
  it("Sobre: mostra o texto do painel quando houver; sem texto, o aviso de hoje (só 'sobre' tem esse aviso)", () => {
    expect(src).toMatch(/policyParagraphs\(content\)\.length \? \(/);
    expect(src.indexOf("policyParagraphs(content).length")).toBeLessThan(src.indexOf('slug === "sobre"'));   // texto publicado vence o aviso
    expect(src).toContain('slug === "sobre"');
  });
  it("Contato: os quatro blocos são cartões e o WhatsApp é botão com ícone", () => {
    expect((src.match(/rounded-xl border border-st-line (?:bg-st-surface )?p-4/g) ?? []).length).toBeGreaterThanOrEqual(4);
    expect(src).toMatch(/<WhatsAppIcon className/);                                    // logo do WhatsApp (07/12/2026)
  });
});

describe("404 geral", () => {
  const src = read("src/app/not-found.tsx");
  it("reaproveita o corpo do 404 da loja (busca e caminhos), tem os links principais e um rodapé com as políticas", () => {
    expect(src).toMatch(/import StoreNotFound from "\.\/\(storefront\)\/not-found"/);
    expect(src).toMatch(/<StoreNotFound \/>/);
    for (const href of ["/c", "/manutencao", "/orcamento", "/institucional/trocas", "/institucional/privacidade"]) expect(src).toContain(`href: "${href}"`);
    expect(src).toMatch(/<footer/);
  });
  it("continua sem consultar o banco (robôs batem em endereços inexistentes)", () => {
    expect(src).not.toMatch(/@\/modules\/|\(storefront\)\/layout|@\/lib\/db/);
  });
});

describe("link vencido", () => {
  const aviso = read("src/components/store/account/expired-link-notice.tsx");
  const naoFui = read("src/app/(storefront)/conta/nao-fui-eu/page.tsx");
  const exclusao = read("src/app/(storefront)/conta/cancelar-exclusao/page.tsx");
  it("o aviso tem ícone e os botões 'Ir para a loja' e 'Falar com o atendimento'", () => {
    expect(aviso).toMatch(/aria-hidden/);
    expect(aviso).toMatch(/Ir para a loja/);
    expect(aviso).toMatch(/Falar com o atendimento/);
  });
  it("as duas páginas usam o aviso com a MESMA frase de hoje", () => {
    expect(naoFui).toMatch(/<ExpiredLinkNotice>/);
    expect(naoFui).toContain("Este link não vale mais (já foi usado ou passou do prazo de 7 dias). Se você não reconhece a troca, fale com o nosso");
    expect(exclusao).toMatch(/<ExpiredLinkNotice>/);
    expect(exclusao).toContain("Este link não vale mais: a exclusão já foi cancelada ou concluída. Se precisar de ajuda, fale com o nosso");
  });
});
