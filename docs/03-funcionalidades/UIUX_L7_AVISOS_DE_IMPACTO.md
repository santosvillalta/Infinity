# Avisos de impacto enxutos no painel — lote L7

> [Índice da documentação](../README.md) › **Funcionalidades**

> Lote **L7** da auditoria de design de 24/10/2026 (Visual 3). O dono aprovou o lote pela prévia (caixa "Sensível · Reversível"
> virando uma linha que abre). Branch `claude/visual3-l7-impacto`, base `main` `e92c969`. Escrito ANTES do código. Muda a
> apresentação de um padrão do #59 (`PAINEL_IMPACTO_ACOES.md`); precisa do "sim" do dono nas capturas antes/depois.

## 1. O problema
O painel de impacto (`src/components/admin/impact-panel.tsx`) aparece **aberto em quase todo formulário** do painel:
- selos, "Para o cliente", "Na operação", "No financeiro", "Como desfazer" e, nas ações críticas, a "Confirmação";
- **2 a 4 vezes na mesma tela** (Orçamento: itens e condições; Produtos: publicar e tirar da loja; Frete; Empresa);
- **no celular chega a ocupar uma tela inteira** antes do primeiro campo.

Para ação que se desfaz com um clique, isso mais polui do que ajuda.

## 2. O que muda (só apresentação; o texto e a fonte única `config/admin-actions.ts` não mudam)
**Regra de quando a caixa vem fechada.** Refeita na revisão do #124 (6384804506, 2 ALTAS): a 1ª versão usava uma fórmula
(`cls !== "financial"` e reversibilidade `reversible`/`none`). Ela recolhia ações que o catálogo marca com efeito em dinheiro (orçamento,
origem do frete, pausar promoção, categoria, kit, expedição). Também recolhia ações "sem nada a desfazer" com efeito externo: verificar
pagamento ou estorno (e-mail), atualizar rastreio (começa o prazo do arrependimento), pedido de privacidade.

Agora vale uma **LISTA DE PERMITIDOS, por nome** (`IMPACT_COLLAPSIBLE` em `impact-panel.tsx`; o teste guarda a lista). São 11 ações:
- rascunho de promoção;
- tirar produto da loja e arquivar;
- adicionar e ligar/desligar opção de venda;
- nome de marca;
- editar orçamento já aceito (fica travado) e pôr em análise;
- elevar e remover a elevação da prioridade da conversa;
- sinônimo da busca.

**Re-revisão do #124 (6385194301), duas MÉDIAS:**
- **MÉDIA-1 (corrigida):** `support.status` **saiu da lista**. Reabrir a conversa soma o contador de reaberturas e grava uma mensagem de
  sistema que o cliente pode ver; "aguardando a equipe" zera o "aguardando desde". É efeito externo, então fica aberta (testado).
- **MÉDIA-2 (decisão consciente, fica):** `product.unpublish`, `product.archive` e `offer.toggle` mudam o que o cliente vê na loja, mas
  são reversíveis por completo e não mexem com dinheiro, e-mail, estoque nem prazo. Recolher aqui é escolha do lote, para limpar a lista
  de Produtos; o texto inteiro continua a um toque.
- **Baixas:** `calendar.event` e `promotion.unschedule` saíram da lista, porque a tela delas usa o OpsAction (sempre aberto) e nunca
  recolhiam. Há também um teste com o **catálogo alterado**: mudar dinheiro, risco, código, reversibilidade ou classe de uma permitida faz
  ela voltar a vir aberta.

Cada uma tem, no catálogo, as cinco condições abaixo:
- reversibilidade **`reversible`**;
- não é financeira;
- **sem** `risk`;
- **sem** código do autenticador;
- "No financeiro" começando por **"Nenhum"**.

O código **confere de novo** essas condições na hora de mostrar. Se o catálogo mudar e uma delas falhar, a caixa volta a abrir
(**falha fechado**). Qualquer ação fora da lista vem **aberta**. Quando é permitida, a caixa vira **uma linha**: os selos e o botão "**Ver o
que muda e como desfazer**" (`<details>` nativo: abre ao tocar e no teclado, sem hover, alvo de 44 px).

**Continua aberto como hoje todo o resto**, entre eles:
- dinheiro;
- irreversível;
- "até um evento" e compensável;
- e-mail ao cliente, prazo legal, estoque, acesso, dados da loja;
- publicar produto.

**Nunca ficam escondidos:**
- o aviso de **risco** (`risk`);
- a linha da **"Confirmação"** (código do autenticador);
- o conteúdo extra que a tela passa (`extra`).

**OpsAction** (bloco que se abre com "Entendi o que vai mudar"): o painel é passado com `sempreAberto`. Assim a pessoa só marca "Entendi"
com o impacto à vista.

**Catálogo:** a revisão sugeriu marcar `order.shipment_save` como "não totalmente reversível" se o texto confirmasse. Com a lista de
permitidos ele já fica aberto, então o catálogo **não** foi mexido neste PR. Isso também evita conflito com o #115, que mexe no mesmo arquivo.

**Leitor de tela:** o grupo continua nomeado ("O que acontece: …"). O texto inteiro continua na página, e o resumo é anunciado
como botão que abre.

## 3. Impacto
- **Painel:** todas as telas que usam `ImpactPanel` com ação recolhível. Loja: nenhuma.
- **Testes:**
  - novo `src/components/admin/__tests__/impact-panel-recolhe.test.ts`, que renderiza de verdade (`react-dom/server`): quando recolhe e
    quando não, e que o texto continua na página;
  - continuam valendo `impact-panel-step-up.test.ts`, `admin-action-impact.test.ts` e `admin-step-up.test.ts`, e o E2E `admin-2fa`
    (`toContainText` lê o texto mesmo com a caixa fechada).
- **Doc do #59** (`PAINEL_IMPACTO_ACOES.md`): ganha uma nota apontando para este documento.

## 4. Cenários de falha
| Falha | Efeito | Como notar |
|---|---|---|
| Uma ação de dinheiro ou irreversível vem fechada | a pessoa não vê o efeito antes de agir | teste: financeira, irreversível, "até um evento" e compensável nunca recolhem |
| O texto some da página ao recolher | leitor de tela e E2E perdem a informação | teste: o HTML continua com "Como desfazer" e a "Confirmação" |
| O risco fica escondido | aviso importante só aparece ao abrir | teste: o risco fica fora do `<details>` |

## 5. Rollback
Reverter o PR. Só o componente de apresentação, sem dado, migration ou configuração.
