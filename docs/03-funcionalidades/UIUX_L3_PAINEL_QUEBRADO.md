# Telas do painel que pareciam quebradas — lote L3

> [Índice da documentação](../README.md) › **Funcionalidades**

> Lote **L3** da auditoria de design de 24/10/2026 (Visual 3). O dono aprovou o lote pela prévia. Branch `claude/visual3-l3-painel`,
> base `main` `e92c969` (já com o #111, V-62). Escrito ANTES do código. Precisa do "sim" do dono nas capturas antes/depois
> (computador e celular, claro e escuro), registrado no PR pela coordenação.

## 1. O problema (visto nas capturas da `main`)
| Tela | O que aparece hoje |
|---|---|
| **Custos** (`/admin/custos`), computador | O campo "Novo custo" é a ação principal da tela, mas fica **espremido**: só aparece "R:" num quadradinho, e a observação mostra "obs. (opcion" |
| **Importação** (`/admin/importacao`), celular | A tabela "Execuções" **não vira cartão**: o nome do arquivo quebra em 3 linhas e "(5 com erro)" sai em âmbar com contraste baixo no escuro (3,2:1) |
| **Importação → detalhe** | O cabeçalho da tabela sai **colado** ("LinhaSituaçãoProblema"). O problema mostra **códigos crus** (`"pending_confirmation"`, `(NEEDS_REVIEW)`). A situação fica em minúscula, sem selo. Aparece "1 item(ns)". "Desfazer esta importação" (irreversível) tem a mesma cara de um botão comum |
| **Integrações**, celular | A tabela "Outras integrações" **não vira cartão** e fica espremida. "não configurada" quebra colado na descrição. O âmbar de "(N sem produto vinculado)" fica com contraste baixo no escuro |
| **Pedido** (`/admin/pedidos/[id]`) | O **Histórico** mostra códigos de programador: `order.placed`, `order.status.delivered`, `refund.succeeded`. A "Observação interna" é um campo de **1 linha** no computador e não tem nome acessível (axe: `label`) |

## 2. O que muda (só apresentação)
1. **Custos:** a coluna "Novo custo" ganha largura mínima, e o campo de valor e a observação aparecem inteiros. Mesmos campos, nomes e ação.
2. **Importação (lista):**
   - a tabela usa o `DataTable` do painel, que vira cartão no celular, como nas outras listas;
   - a situação aparece como selo, com os rótulos que já existem em `config/labels.ts` (`importStatusLabels`);
   - o âmbar cru vira o token `text-ad-warning`, com contraste certo nos dois temas.
3. **Importação (detalhe):**
   - as duas tabelas usam o `DataTable`, com colunas espaçadas e cartão no celular;
   - situação da linha em selo (`importRowStatusLabels`);
   - "1 item / 2 itens" e "Importar 1 pedido / 4 pedidos";
   - resumo em grade de 2 colunas no celular;
   - "Desfazer esta importação" fica com a cara de ação de perigo (botão `danger` do painel). A ação e o painel de impacto continuam iguais. **Não há passo extra de confirmação** (nem antes nem depois deste lote: a página não tem `ConfirmButton` e `import.rollback` é `stepUpExempt` no catálogo); a confirmação de verdade fica para outro PR, aberto pela coordenação (revisão do #120);
   - o texto do problema é **o mesmo gravado pelo serviço**, só com os códigos trocados na tela. `"pending_confirmation"` vira "aguardando sua confirmação", `"ambiguous"` vira "ambíguo", e a marca ` (NEEDS_REVIEW)` sai porque a linha já está na lista "precisam de revisão". A função pura é `importProblemText` (`config/labels.ts`). Nada muda no banco nem no serviço.
4. **Integrações:** "Outras integrações" usa o `DataTable` (cartão no celular), com a situação em selo ("Configurada" / "Não configurada"), e o âmbar vira `text-ad-warning`.
5. **Pedido → Histórico:**
   - cada registro aparece com uma frase em português, pela função pura `orderHistoryLabel` (`config/labels.ts`). Exemplos: "Pedido criado", "Situação: Entregue" (com o rótulo de `orderStatusLabels`), "E-mail enviado ao cliente: pagamento aprovado", "Estorno concluído";
   - **só traduzo os códigos de significado claro**. Os outros (ex.: conciliação, exceções de pagamento) **continuam mostrando o código**, para não pôr na tela uma frase que diga mais do que o registro diz (R-101).

   A "Observação interna" ganha nome acessível e altura de 3 linhas no computador.

**Não muda:** nenhuma ação, service, consulta, permissão, painel de impacto, código do autenticador, rota ou dado. Os textos gravados no banco
continuam iguais; só a tela os apresenta.

## 3. Impacto
- **Painel:** as 5 telas acima. Loja: nenhuma. Ficam de fora o #113 (orçamento, Textarea, rolagem) e o #115 (`importacao/actions.ts`,
  planilha de produtos), porque nenhum dos dois toca estes arquivos de tela.
- **Testes:**
  - novo `src/components/admin/__tests__/l3-painel-quebrado.test.ts`, que lê as telas e testa as funções puras `orderHistoryLabel` e `importProblemText`;
  - os testes que já leem estas telas (`finance-pages`, `next-step-page`, `link-style`, `admin-action-impact`) continuam valendo.
- **Nomes de classe** sem cara de anúncio (V-62): uso o `adm-tabela` do #111.

## 4. Cenários de falha
| Falha | Efeito | Como notar |
|---|---|---|
| Um código novo de histórico não está no mapa | aparece o código, como hoje | teste: código desconhecido devolve o próprio código (nunca uma frase inventada) |
| A troca de texto no problema da importação apaga informação | a equipe perde o motivo da linha | teste: o texto continua com o identificador e a frase do serviço; só os 3 códigos mudam |
| Coluna "Novo custo" larga demais no computador | aperta a coluna "Produto" | capturas a 1280 px |

## 5. Rollback
Reverter o PR. Só aparência e duas funções puras de rótulo, sem dado, migration ou configuração.
