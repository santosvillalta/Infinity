/**
 * Página de Frete mais fácil (docs/03-funcionalidades/UIUX_FRETE_MAIS_FACIL.md): lê o código das telas (como `finance-pages.test.ts`).
 * Só a APRESENTAÇÃO muda — a ordem das seções, os textos e os exemplos. As ações, os campos enviados, os painéis de impacto e as
 * âncoras continuam EXATAMENTE os de antes, e nenhum outro campo da página pode atrapalhar os nomes que o teste de ponta a ponta
 * (`fluxos-criticos`: "frete: testar CEP coberto e não coberto") procura por trecho.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync("src/app/(admin)/admin/frete/page.tsx", "utf8");
const teste = readFileSync("src/components/admin/shipping-test.tsx", "utf8");
const acoes = readFileSync("src/app/(admin)/admin/frete/actions.ts", "utf8");
const pos = (s: string) => { const i = page.indexOf(s); expect(i, `não achei: ${s}`).toBeGreaterThanOrEqual(0); return i; };

describe("Frete — a ordem em que as coisas acontecem", () => {
  it("quatro seções numeradas: 1 De onde sai e retirada → 2 Melhor Envio → 3 Tabela própria → 4 Testar frete", () => {
    const ordem = ["1. De onde sai e retirada", "2. Melhor Envio", "3. Tabela própria", "4. Testar frete"].map(pos);
    expect(ordem).toEqual([...ordem].sort((a, b) => a - b));
  });
  it("o Melhor Envio é o principal: a cotação é automática e precisa do CEP de origem e do peso e das medidas dos produtos", () => {
    expect(page).toMatch(/\(principal\)/);
    expect(page).toMatch(/cotação é automática|calcula o frete sozinho/);
    expect(page).toMatch(/peso e as medidas de cada produto/);
    expect(page).toMatch(/Frete e medidas/);   // onde cadastrar (a seção do produto)
  });
  it("a tabela própria é opcional e diz que quem usa o Melhor Envio não precisa dela; e é a reserva (só entra se o Melhor Envio falha)", () => {
    expect(page).toMatch(/\(opcional\)/);
    expect(page).toContain("Usa o Melhor Envio? Então não precisa desta tabela.");
    expect(page).toMatch(/só entra no checkout quando o Melhor Envio não está configurado, não responde ou não devolve opção para o CEP/);   // B-3: o código só pula a tabela se o Melhor Envio devolveu opções
  });
  it("o produto sem peso/medidas aparece na seção do Melhor Envio (e não só no teste), com link para cada um", () => {
    const me = page.slice(pos("2. Melhor Envio"), pos("3. Tabela própria"));
    expect(page).toMatch(/const semMedidas = s\.activeProductsWithoutDimensions/);   // a lista que o serviço já devolvia
    expect(me).toMatch(/semMedidas\.length > 0/);
    expect(me).toMatch(/\/admin\/produtos\/\$\{p\.id\}/);
  });
});

describe("Frete — nada do que o frete faz mudou", () => {
  it("as mesmas cinco ações, nas mesmas formas — mais o prazo de despacho (pedido do dono, 31/10) e o frete grátis com teto (R-190)", () => {
    expect(page).toMatch(/import \{ saveOriginAction, saveDispatchDaysAction, addRuleAction, removeRuleAction, saveTableOptionsAction, saveFreeShippingAction, testQuoteAction \} from "\.\/actions"/);
    for (const a of ["saveOriginAction", "saveDispatchDaysAction", "addRuleAction", "removeRuleAction", "saveTableOptionsAction", "saveFreeShippingAction"]) expect(page).toMatch(new RegExp(`<form action=\\{${a}\\}`));
    expect(page).toMatch(/<ShippingTest action=\{testQuoteAction\}/);
    for (const a of ["saveOriginAction", "saveDispatchDaysAction", "addRuleAction", "removeRuleAction", "saveTableOptionsAction", "saveFreeShippingAction", "testQuoteAction"]) expect(acoes).toContain(`export async function ${a}`);
  });
  it("os mesmos campos enviados (nome de cada <input>)", () => {
    for (const campo of ["originZip", "pickupAddress", "displayName", "freeAbove", "cap", "isActive", "zipFrom", "zipTo", "maxWeightKg", "price", "etaDays", "index"]) expect(page).toContain(`name="${campo}"`);
    for (const campo of ["destinationZip", "offerId", "quantity", "subtotal", "weightG", "heightCm", "widthCm", "lengthCm"]) expect(teste).toContain(`name="${campo}"`);
  });
  it("os painéis de impacto: origem, frete grátis (R-190: seção própria) e tabela (opções e faixas)", () => {
    expect(page).toContain('<ImpactPanel action="shipping.origin" />');
    expect(page).toContain('<ImpactPanel action="shipping.free_above" />');
    expect(page).toContain('<ImpactPanel action="shipping.table" compact />');
  });
  it("as âncoras #tabela e #testar (outras telas apontam para elas) e a confirmação ao remover uma faixa", () => {
    expect(page).toContain('<div id="tabela" />'); expect(page).toContain('<div id="testar" />'); expect(page).toContain('<div id="frete-gratis" />');
    expect(page).toMatch(/<ConfirmButton message=\{`Remover a faixa /);
    expect(acoes).toMatch(/backWith\(`\/admin\/frete\$\{hash\}`/);
  });
  it("a página continua exigindo a permissão pelo serviço e a frase de que sem cobertura a compra fica bloqueada", () => {
    expect(page).toMatch(/getShippingSettings\(user\)/);
    expect(page).toMatch(/a compra fica bloqueada — nunca vira frete grátis/);
  });
});

describe("Frete — um exemplo em cada campo, com texto simples e verdadeiro", () => {
  it("origem e retirada: CEP e endereço de exemplo", () => {
    expect(page).toContain('placeholder="01001-000"');
    expect(page).toContain("Rua das Flores, 100");
    expect(page).toMatch(/Deixe vazio para não oferecer retirada/);
  });
  it("tabela: o exemplo completo de faixa e um exemplo em cada campo", () => {
    expect(page).toContain("CEP 01000-000 a 05999-999, até 5 kg, R$ 20,00, 1 dia útil — Motoboy SP");
    for (const ex of ['placeholder="Motoboy SP"', 'placeholder="150,00"', 'placeholder="30,00"', 'placeholder="01000-000"', 'placeholder="05999-999"', 'placeholder="5"', 'placeholder="20,00"', 'placeholder="1"']) expect(page).toContain(ex);
  });
  it("frete grátis: as duas escolhas dizem só o que é verdade nas duas (nada de \"como é hoje\")", () => {
    expect(page).toContain("Cada entrega perde até o limite.");
    expect(page).toContain("A mais barata sai grátis até o limite. Nas outras, o cliente paga a diferença.");
    expect(page).not.toMatch(/Como é hoje/);
  });
  it("texto verdadeiro: vale a faixa cadastrada primeiro (não 'a mais barata') e o frete grátis é 'a partir de' (>=)", () => {
    // só a seção da TABELA: a seção "Frete grátis" tem a escolha "Pela entrega mais barata" (docs/03-funcionalidades/FRETE_GRATIS_MAIS_BARATA.md), que é outra coisa
    expect(page.slice(pos('<Section title="3. Tabela própria'), pos('<Section title="4. Testar frete"'))).not.toMatch(/mais barata/);
    expect(page).toMatch(/vale a que foi cadastrada primeiro/);
    expect(page).not.toMatch(/Frete grátis acima de/);
    expect(page).toMatch(/Frete grátis a partir de \(R\$\)/);
  });
  it("testar frete: exemplos nos campos (CEP, pedido, pacote manual)", () => {
    for (const ex of ['placeholder="04567-000"', 'placeholder="350,00"', 'placeholder="500"', 'placeholder="10"', 'placeholder="15"', 'placeholder="20"']) expect(teste).toContain(ex);
    expect(teste).not.toContain('placeholder="00000-000"');
  });
});

describe("Frete — não atrapalhar os testes de ponta a ponta (eles procuram os nomes por TRECHO, sem diferenciar maiúscula)", () => {
  /** O texto que dá nome a cada controle: <FieldLabel …> (rótulo + ajuda), aria-label e <label>…</label> da página e do teste. */
  const nomes = [...[page, teste].flatMap((src) => [
    ...[...src.matchAll(/<FieldLabel\b[^>]*>/g)].map((m) => m[0]),
    ...[...src.matchAll(/aria-label="[^"]*"/g)].map((m) => m[0]),
    ...[...src.matchAll(/<label\b[^>]*>[\s\S]*?<\/label>/g)].map((m) => m[0]),
  ])];
  const quantos = (trecho: string) => nomes.filter((n) => n.toLowerCase().includes(trecho.toLowerCase())).length;
  it.each(["CEP de destino", "Produto", "Quantidade", "Peso (g)", "Altura (cm)", "Largura (cm)", "Comprimento (cm)"])("só UM controle da página tem '%s' no nome", (trecho) => {
    expect(quantos(trecho)).toBe(1);
  });
  it("o botão e o resumo que o teste clica continuam com o mesmo nome", () => {
    expect(teste).toContain('"Testar frete"');
    expect(teste).toContain("Ou informe o pacote manualmente");
  });
});

describe("Frete — rodada da revisão do #71 (B-1, B-2, B-3, B-4, B-5)", () => {
  const catalogo = readFileSync("config/admin-actions.ts", "utf8");
  const linhaFreeAbove = catalogo.split("\n").findIndex((l) => l.includes('"shipping.free_above"'));
  const textoFreeAbove = catalogo.split("\n").slice(linhaFreeAbove, linhaFreeAbove + 3).join("\n");
  it("B-1: o painel de impacto do frete grátis diz 'a partir do valor' (o código usa >=), como o campo da tela — nunca 'acima do valor'", () => {
    expect(linhaFreeAbove).toBeGreaterThanOrEqual(0);
    // R-190: o frete grátis vale para todas as opções, com teto (o "tabela desligada" foi para o painel da tabela, `shipping.table`)
    expect(textoFreeAbove).toContain("Pedidos a partir do valor informado têm o frete abatido em todas as opções (Melhor Envio e tabela)");
    expect(textoFreeAbove).not.toMatch(/acima do valor/);
    expect(page).toMatch(/Frete grátis a partir de \(R\$\)/);
  });
  it("B-2: o CEP de origem é pré-requisito de TUDO (nem a tabela nem a retirada sem ele), na ajuda do campo, na seção 2 e num aviso fixo quando está vazio", () => {
    expect(page).toMatch(/sem ele nenhuma opção de frete \(nem a tabela, nem a retirada\) é calculada/);
    expect(page).not.toMatch(/sem ele o Melhor Envio não consegue calcular o frete/);   // a frase imprecisa
    expect(page).toMatch(/!s\.originZip && <Feedback kind="warning"/);
    expect(page).toMatch(/desde que o CEP de origem esteja preenchido/);
  });
  it("B-3: a tabela entra quando o Melhor Envio não está configurado, não responde OU não devolve opção para o CEP; R-190: o frete grátis vale para todas as opções", () => {
    expect(page).toMatch(/não devolve opção para o CEP/);
    expect(page).not.toMatch(/se o Melhor Envio cotar o CEP, a tabela não é usada/);   // era verdade quando o frete grátis era só da tabela
    expect(page).toMatch(/Vale para todas as opções do checkout \(Melhor Envio e tabela\)/);
    expect(page).toMatch(/A tabela também usa o CEP de origem e o peso dos produtos/);
  });
  it("B-4: o link do aviso de produtos sem medidas diz 'Ver produtos' (leva à lista geral), não 'Ver todos'", () => {
    expect(page).toMatch(/>Ver produtos<\/Link>/);
    expect(page).not.toMatch(/Ver todos/);
  });
  it("B-5: no computador o campo do produto ocupa duas colunas (cinco no total): o seletor não corta '— informar pacote manualmente'", () => {
    expect(teste).toContain("lg:grid-cols-5");
    expect(teste).toMatch(/<FieldLabel label="Produto"[^>]*className="lg:col-span-2"/);
  });
});
