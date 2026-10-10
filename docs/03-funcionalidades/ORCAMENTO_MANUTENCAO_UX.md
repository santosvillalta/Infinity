# Orçamento e manutenção — experiência pública e operação no painel

> [Índice da documentação](../README.md) › **Funcionalidades**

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

## 5. Revisão independente do trilho (10/10/2026) — correções com prova

Revisão de leitura do trilho inteiro (#10 → #12 → #13 em 45da8f7): **aprovado com ressalvas**, sem acesso indevido a
orçamento alheio nem preço vindo do cliente. O que tocava dinheiro e abuso foi corrigido antes da integração, cada item com
teste que falha no código antigo (`tests/db/quote-review-fixes.test.ts`, `tests/db/maintenance.test.ts`; registros em
`docs/evidence/quote-review/`).

| Achado | O que acontecia | Correção |
|---|---|---|
| A1 (média) — R-56 | A conversão em pedido lia itens/preços **fora** da transação: uma edição de preço ao mesmo tempo gerava pedido com valor diferente do orçamento (pedido R$ 49,75 × orçamento R$ 0,01); duas conversões simultâneas quebravam no índice único | `placeOrderFromQuote` trava a linha do orçamento e relê tudo dentro da transação; conversão repetida devolve o mesmo pedido e o e-mail sai uma vez |
| A2 (média) — R-72 | Pedido de orçamento pela loja sem nenhum limite (inundação do painel; texto plantado na lista de orçamentos de outro e-mail); a rota de manutenção limitava pelo 1º X-Forwarded-For, que o visitante troca a cada envio | Origin obrigatório; cota por IP confiável (20/h) e por e-mail (5/h), a mesma para orçamento e manutenção (`config/quotes.ts`); a rota usa o IP confiável. Reenvio do mesmo pedido e formulário inválido não gastam a cota de criação; teto de tentativas (30/h por IP, 15/h por e-mail) para o custo de validar |
| A4 (baixa) | Cookie de permissão: uma entrada forjada com prazo maior escondia a permissão válida do mesmo orçamento | Cada entrada é conferida pela assinatura; nenhuma esconde outra |
| A5 (baixa) | Ação do painel sem o campo `from` (estado visto) pulava a proteção de tela antiga | `seenQuoteStatus`: sem `from` válido → conflito "recarregue" |
| A3 (média, deploy) — R-52 | Sem política de IP (`CLIENT_IP_SOURCE=none`), terceiros podem trancar o dono (cota de códigos por e-mail) | Pré-condição de lançamento (a prontidão já bloqueia produção sem política) |
| A6/A7 (baixa) | Documentação desatualizada e dívidas antigas | R-50 → R-71; R-56 fechado; R-58/R-59 registrados; `.env.example` documenta `QUOTE_PUBLIC_ACCESS`; ordem dos rollbacks SEC-01B → SEC-01 escrita no script; consulta do produto de partida saiu da página para o service (UI não acessa Prisma) |

**Acompanhamento (revisão independente de `b92ff10`, aprovada com ressalvas baixas):** validação de itens e de fotos saiu
da gravação — foto recusada, produto indisponível e item sem descrição também NÃO gastam a cota de criação; a mensagem diz o
tempo real de espera e oferece o WhatsApp. **Revisão de `f2d9caa`:** como envio inválido deixou de contar, o custo de validar
ficou sem teto — agora há um balde de **tentativas** (todo envio com formulário válido conta, antes de qualquer acesso ao
banco; 30/h por IP confiável, 15/h por e-mail), separado da cota de **criação**; com esse teto, o reenvio do mesmo pedido é
consultado antes da cota de criação e devolve o número mesmo com ela esgotada (resposta perdida no 5º pedido da hora); o teste da trava (A1) espera pela sessão bloqueada pela própria transação (`pg_blocking_pids`), não por
qualquer espera do banco; testes da camada de ações (`tests/db/quote-actions.test.ts`) provam a ligação do A5 e do Origin.

**R-72 — decisão do dono (10/10), feita em PR próprio:** o limite reduz volume, mas um único pedido com o e-mail de outra
pessoa aparecia na consulta dela. Agora o que o visitante escreveu (observações, itens descritos à mão, nome e empresa) só
aparece na consulta depois que a equipe ENVIA o orçamento (`docs/05-seguranca/R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md`).

Rollback: reverter os commits da revisão (sem migration; os limites são em memória).
