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
**Regra de quando a caixa vem fechada.** Ela vira **uma linha**, com os selos e o botão "**Ver o que muda e como desfazer**" (`<details>`
nativo: abre ao tocar e no teclado, sem depender de hover), **só quando as três condições valem:**
- a ação **não é financeira** (`cls !== "financial"`);
- **se desfaz por completo** (`reversible`) ou não tem o que desfazer (`none`);
- não é irreversível.

Isso vale, por exemplo, para publicar ou tirar produto, itens e condições do orçamento, origem do frete, dados da empresa, categorias
e rascunho de promoção (cerca de metade das 103 ações).

**Continuam abertas, como hoje:**
- **toda ação financeira**, por exemplo preço, custo, estorno, publicar promoção. Mantém a decisão do #59 de que dinheiro tem painel completo;
- **toda irreversível**;
- as que se desfazem **só até um evento** (`reversible_until`) e as **compensáveis** (`compensable`).

**Nunca ficam escondidos:**
- o aviso de **risco** (`risk`, em âmbar);
- o conteúdo extra que a tela passa (`extra`).

A linha da "Confirmação" (código do autenticador) vai junto para dentro do "Ver o que muda": o próprio campo do código continua à
vista, com o rótulo dele.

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
