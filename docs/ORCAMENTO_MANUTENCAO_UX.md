# Orçamento e manutenção — experiência pública e operação no painel

> Branch `claude/quote-request-experience`, empilhada sobre o PR #12 (`claude/quote-email-lookup` @ e3800f5), que está
> sobre o PR #10 (SEC-01 @ 99e58a4). Ordem de integração: #10 → #12 → esta branch. Nada aqui está em produção.
> Visual aprovado pelo proprietário em dois checkpoints (solicitação: 4c7caba; acompanhamento: d68698d).

## 1. Fluxos

| Rota | O que faz |
|---|---|
| `/orcamento` | Pedido guiado em 3 etapas (itens → contato → revisão). Vários itens; produto do catálogo via `?produto=`; item livre com relato de conserto opcional |
| `/orcamento?acompanhar` | Consulta própria: e-mail → código → lista → detalhe → aprovar/recusar |
| `/orcamento?numero=N` | Abre o orçamento N **se** a sessão/conta já o autoriza; sozinho não abre nada (SEC-01/01B intactos) |
| `/orcamento?assunto=manutencao` | Redireciona para `/manutencao#solicitar` (inalterado) |
| `/manutencao` | Assistente de manutenção (inalterado), textos de acompanhamento pelo e-mail confirmado |

## 2. Relatos de conserto por item (sem migration)

O item de orçamento só guarda descrição e quantidade. "O que está acontecendo" e "Condições do material"
(`config/quotes.ts → MATERIAL_CONDITIONS`) vão em texto nas **observações** do orçamento, depois do texto livre do
cliente, no bloco `Itens para conserto — relato do cliente (não é diagnóstico):`.

- Cada relato cita posição na revisão, quantidade e **descrição exata** do item (o painel não garante a ordem dos itens).
- Duas descrições iguais com relato são barradas no navegador (o relato poderia ser lido no item errado).
- Limite: 1.000 caracteres no total (`quoteRequestLimits.maxMessageChars`, o mesmo do schema). Acima disso, erro com o
  excesso antes do envio; nada é cortado. O servidor também recusa (nunca trunca).
- É **texto histórico**: não acompanha edições da equipe nos itens. O painel e a área do cliente dizem isso.
- Campos estruturados por item exigiriam migration — decisão de domínio separada, não feita.

## 3. Painel: tela antiga não altera a decisão do cliente

Antes desta etapa, só a troca de situação respeitava o estado visto pela tela (`from`). Editar item, preço,
condições, incluir ou remover item de uma tela aberta em "enviado" alterava um orçamento que o cliente já tinha
aprovado (reproduzido em `tests/db/quote-admin-flow.test.ts`, que falhava antes da correção).

Agora `addQuoteItem`, `updateQuoteItem`, `removeQuoteItem` e `updateQuoteTerms` aceitam `expectedFrom` (o `from` do
formulário) e fazem a conferência **dentro da transação, com a linha do orçamento travada** — a mesma trava de
`respondToQuote`. Tela antiga → conflito "recarregue"; recarregada, a equipe vê o estado atual. Sem `expectedFrom`
(chamadas internas), o comportamento é o anterior. Sem mudança de schema. Rollback: reverter o commit.

## 4. Limitações conhecidas (comprovadas)

- Conversão em pedido (`placeOrderFromQuote`) exige que todos os itens sejam do catálogo; orçamento com item livre
  ou de conserto é barrado com "Itens sem produto do catálogo precisam ser cadastrados antes da conversão".
- O domínio permite editar orçamento **aceito** (com a tela atualizada). Isso muda valores depois da aprovação do
  cliente sem nova aprovação — risco preexistente; exigiria versão/reaprovação (decisão de domínio).
- O cliente pode aprovar valores alterados pela equipe segundos antes, se a tela dele for anterior à edição
  (não há versão do orçamento na resposta) — risco preexistente, mesma decisão acima.
- WhatsApp flutuante fica fora de `/orcamento` e `/manutencao` (essas páginas oferecem o WhatsApp no conteúdo).
