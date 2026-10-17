# Evidência — página de Frete mais fácil

> [Índice da documentação](../../README.md) · Doc: [`UIUX_FRETE_MAIS_FACIL.md`](../../03-funcionalidades/UIUX_FRETE_MAIS_FACIL.md)

Ordem do rito: doc (impacto, falhas, rollback) e testes novos → **antes** (falham) → a página → **depois**. Só a apresentação
muda; nenhuma regra de frete. Os testes leem o código das telas (como os de Financeiro e Custos).

| Arquivo | O que mostra |
|---|---|
| [`before.log`](before.log) | `main` `2f7b49b` com o doc e os testes novos (commit `3e83857`), sem a mudança da página: **8 de 21 falham** (a ordem das seções, os textos e os exemplos nos campos) e 13 passam, que são as travas do que não pode mudar. |
| [`after.log`](after.log) | Com a página (commit `9d1cd7a`): `frete-page` **21/21**, registro do painel de impacto do #59 (`admin-action-impact`) 36/36 e `roles` 3/3; typecheck sem erros e lint sem erros nem avisos nos arquivos tocados. |
| [`revisao-antes.log`](revisao-antes.log) | **Rodada da revisão** (`a1337e7`: B-1 a B-5). **Antes:** doc e testes novos no commit `4466ed8`, sem o código: `frete-page` **6 de 26 falham** (a frase do catálogo de impacto, o CEP de origem como pré-requisito de tudo, quando a tabela entra, "Ver produtos", a largura do seletor e a frase antiga da tabela). |
| [`revisao-depois.log`](revisao-depois.log) | **Depois** (código em `cde4b76`): `frete-page` **26/26**, registro do #59 (`admin-action-impact`) 36/36, `held-charge-cancel-texts` 5/5 e `roles` 3/3. |
| [`revisao-checks.log`](revisao-checks.log) | typecheck e lint, saída bruta. Build e E2E não rodados aqui; o CI roda. |

## O que os testes travam (e não pode mudar)
- As cinco server actions, os campos enviados por cada formulário e os três painéis de impacto (`shipping.origin`,
  `shipping.free_above`, `shipping.table`), cada um onde estava.
- As âncoras `#tabela` e `#testar` e a confirmação ao remover uma faixa.
- Os nomes que o teste de ponta a ponta `frete: testar CEP coberto e não coberto` procura **por trecho**: "CEP de destino",
  "Produto", "Quantidade", "Peso (kg)", "Altura (cm)", "Largura (cm)", "Comprimento (cm)". Só um controle da página tem cada um.

## O que foi corrigido no texto (o código não mudou)
- "A faixa mais barata … é a oferecida" era falso: vale a **primeira faixa cadastrada** que cobre o CEP e o peso.
- "Frete grátis acima de" é, no código, "a partir de" (`>=`).

## Não rodado aqui
E2E (o CI roda; a fila local estava carregada). O teste de ponta a ponta existente cobre o "Testar frete" com os mesmos nomes de campo.

## Capturas
Na pasta da coordenação `capturas/frete/`, fora do repositório: antes e depois, computador (1280 px) e celular (390 px), mais
um "Testar frete" com resposta em cada versão, com um `LEIA-ME.md`. Dados fictícios.
