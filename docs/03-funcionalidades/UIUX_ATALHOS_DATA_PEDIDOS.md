# Atalhos de período na lista de pedidos do painel

> [Índice da documentação](../README.md) › **Funcionalidades**

> Item 2 da prévia de UI/UX (o que esperava o filtro de datas da lista ler o dia de Brasília — #42, já na `main`). Branch
> `claude/uiux-orders-date-shortcuts`, base `main` `e7e4698` (11/10/2026). Escrito ANTES do código; precisa do "sim" do dono
> (capturas antes/depois com a coordenação).

## 1. O que muda
- **Lista de pedidos (`/admin/pedidos`):** acima dos campos "De / Até", os mesmos atalhos do Financeiro (#41) — **Todo o
  período**, Hoje, 7 dias, 30 dias, Este mês, Mês passado. Um toque aplica o período; o atalho em uso fica marcado (cor de
  fundo e `aria-current`). "Todo o período" tira o filtro de datas (é o padrão da lista, que não tem período inicial).
- Os atalhos **mantêm** a busca, a situação (aba) e os filtros de estorno/pagamento da tela, e voltam para a 1ª página. Os
  campos "De / Até" mostram o período escolhido, e o formulário continua valendo para qualquer intervalo.
- **Correção junto (mesmo assunto):** a paginação da lista perdia "De / Até" — a página 2 de um período mostrava pedidos de
  qualquer data. Agora os links de página levam todos os filtros da tela (data inválida na URL não é levada adiante).
- **Fonte única, sem regra nova:**
  - o "hoje" dos atalhos passa a vir de `toCivilDate` (`src/lib/dates.ts`, o dia da loja), em vez de uma conta de fuso
    própria dentro de `date-shortcuts.ts`;
  - a interpretação das datas continua no serviço, como já era: `orderFilterSchema` → `civilDayBounds` ("Até 11/10" inclui o
    dia 11 inteiro no horário de Brasília). A tela só monta links;
  - o link com período sai de uma função só (`periodHref`, em `date-shortcuts.ts`), usada pelos atalhos e pela paginação;
  - a faixa de atalhos é um componente só (`DateShortcutNav`), usado pelo Financeiro e pelos Pedidos. **O Financeiro fica
    igual** (mesmos links, mesma ordem, mesmas classes; sem "Todo o período", porque lá o padrão são os últimos 30 dias).

## 2. Computador e celular
- Os atalhos quebram linha quando não cabem; no celular, cada um tem 40 px de altura (alvo de toque), como no Financeiro.
- Nada depende de passar o mouse: o atalho em uso é marcado pela cor de fundo e anunciado pelo leitor de tela (`aria-current`);
  a faixa tem nome ("Período").

## 3. Impacto
- **Só leitura e navegação** (links GET). Nenhuma regra de pedido, pagamento, estoque ou acesso muda; o serviço continua
  validando e interpretando as datas; a permissão da lista continua `orders.read`.
- **Financeiro:** só troca a marcação inline pelo componente compartilhado, com o mesmo resultado (teste confere os links).
- **Sem migration, dado ou configuração.**

## 4. Cenários de falha
- **Perto da meia-noite:** vale o dia de Brasília, não o de UTC (testes dos atalhos, agora sobre `toCivilDate`).
- **Data impossível na URL** (ex.: 30/02): aviso e lista sem o filtro de datas, como antes; a paginação não leva a data
  inválida adiante; nenhum atalho fica marcado.
- **Só "De" ou só "Até":** vale o que foi digitado (como antes); nenhum atalho fica marcado; a paginação mantém o que houver.
- **Clique duplo / resposta perdida / concorrência:** não se aplicam — são links, nada é gravado.
- **Acesso de outra pessoa:** a lista continua exigindo `orders.read`; os atalhos não mostram nada a mais.
- **Abas de situação:** continuam como antes — o número de cada aba é de todo o período, e trocar de aba começa sem
  período. Levar o período para as abas pediria contadores por período (mudança no serviço): fica como sugestão, fora deste PR.

## 5. Testes
- `src/components/admin/__tests__/date-shortcuts.test.ts` (ampliado, escrito antes): `periodHref` (mantém filtros, sem
  período, codificação, mesmo link do Financeiro) e os atalhos sobre o dia da loja.
- `src/components/admin/__tests__/date-shortcut-nav.test.ts` (novo, escrito antes): atalho marcado, "Todo o período",
  filtros mantidos, alvo de toque no celular; Financeiro com os mesmos links de antes.
- `src/components/admin/__tests__/orders-list-period.test.ts` (novo, escrito antes): a lista usa a faixa com "Todo o
  período" e a paginação leva "De / Até" (lê o código da página).
- Evidência: `docs/evidence/uiux-atalhos-pedidos/`.

## 6. Rollback
Reverter o PR. Sem migration, dado ou configuração.
