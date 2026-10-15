# Evidência — painel de impacto em todas as ações sensíveis do painel (Fase 2)

> [Índice da documentação](../../README.md) · Doc: [`PAINEL_IMPACTO_ACOES.md`](../../03-funcionalidades/PAINEL_IMPACTO_ACOES.md)

Ordem do rito: doc (impacto, falhas, rollback) → testes novos → **antes** (falham / reproduzem a O1) → config, registro e
telas → **depois**. Banco `_test` local e banco fictício de capturas; nada de produção; e-mails só `@exemplo.com`.

| Arquivo | O que mostra |
|---|---|
| [`before.log`](before.log) | `main` `b0f6718` + testes novos: `admin-action-impact.test.ts` com 13 falhas — registro inexistente, textos A1–A4 iguais aos antigos, `inventory.adjust` sem tela e as telas de pedido, pós-venda, orçamento e usuários sem as chaves. `r118-refund-emails.test.ts` (hoje `r117`) passa: o registro mostra os três e-mails, e os `it.fails` (comportamento desejado) passam porque o problema existe. |
| [`revisao-antes.log`](revisao-antes.log) | **Correção da revisão independente** (SHA revisado `8425122`): merge da `main` `f40dc78` + os testes novos da revisão, sem as correções. `admin-action-impact` com 17 falhas (M1–M3, B1–B12 e B15, mais as três listas de chaves por tela) e `held-charge-cancel-texts` com 1 (M3). |
| [`revisao-depois.log`](revisao-depois.log) | Head `6a77d4e`: os mesmos testes e todas as suítes que leem as telas, a config ou o painel — 19 arquivos, 122 testes verdes (inclui o `r117` no banco `_test`). |
| [`conferencia-antes.log`](conferencia-antes.log) | **Conferência do delta `8425122..39be60e`** (aprovado com risco residual, condicionado): `39be60e` mais os testes novos, sem as correções. `admin-action-impact` com 7 falhas: N1, N2, N3, N4, N7, B9 e a lista de chaves da tela do pedido. |
| [`conferencia-depois.log`](conferencia-depois.log) | Código `fad2fe8`: 36/36 e 5/5 nos dois arquivos; as mesmas 19 suítes da rodada anterior, 128 testes verdes (inclui o `r117` no banco `_test`). E2E com o build de `fad2fe8`: 73/73 e `checkout-pro` 11/11. |
| [`after.log`](after.log) | Os mesmos testes passam (15), mais todos os testes de config e de componentes do painel, inclusive os que leem as telas (#53, #55, #57). `r118` (hoje `r117`) igual (registro). Typecheck e lint. E2E com build de produção: na 1ª rodada, 1 seletor do `r37` passou a pegar os itens do painel e foi corrigido; na 2ª, os da lista de telas deram 73/73 e o `checkout-pro` 11/11. No topo, o resultado da correção da revisão: de novo 73/73 e 11/11 no build do `6a77d4e`. |

## O que os testes garantem daqui para frente

- **Toda server action exportada do painel está classificada** em `config/admin-action-impact.ts`: chave do painel ou
  `{ fora: motivo }`. Uma action nova sem classificação faz o teste falhar — são as "situações futuras".
- **Nenhuma chave fica solta:** toda chave do config serve a alguma action e aparece em alguma tela do painel.
- **Os textos A1–A5 e os da revisão (M1–M3, B1–B15) continuam iguais ao código**: cada variante por situação tem a
  frase travada (ex.: concluir um cancelamento, recusar um orçamento aceito, envio manual da devolução). E as ações
  que só consultam ou registram não ganham o alarme de "irreversível".

## Capturas

As capturas ficam na pasta da coordenação `capturas/impacto/`, fora do repositório. São 34 telas, cada uma numa pasta com
`computador.png` (página inteira, blocos abertos), `celular.png` (390 px, a partir do 1º painel) e um `LEIA-ME.md` com o
que conferir e a lista dos painéis da tela. Os dados são fictícios, criados pelos serviços no banco de capturas:
orçamentos, uma exceção "pago sem estoque" e duas importações da planilha de teste.

Na correção da revisão (`6a77d4e`) foram refeitas só as telas que mudaram (01–06, 08–14, 17, 19, 30, 31), com o SHA e
"o que mudou" no LEIA-ME de cada uma, mais cortes do celular nos painéis de baixo e na 2ª confirmação (02, 08, 09, 14,
18). O LEIA-ME geral da pasta diz quais.

Na tela de integrações, o servidor das capturas usou credenciais **falsas** do Mercado Livre, só para mostrar o formulário
de conexão; nada foi chamado no ML.
