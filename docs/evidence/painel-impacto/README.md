# Evidência — painel de impacto em todas as ações sensíveis do painel (Fase 2)

> [Índice da documentação](../../README.md) · Doc: [`PAINEL_IMPACTO_ACOES.md`](../../03-funcionalidades/PAINEL_IMPACTO_ACOES.md)

Ordem do rito: doc (impacto, falhas, rollback) → testes novos → **antes** (falham / reproduzem a O1) → config, registro e
telas → **depois**. Banco `_test` local e banco fictício de capturas; nada de produção; e-mails só `@exemplo.com`.

| Arquivo | O que mostra |
|---|---|
| [`before.log`](before.log) | `main` `b0f6718` + testes novos: `admin-action-impact.test.ts` com 13 falhas — registro inexistente, textos A1–A4 iguais aos antigos, `inventory.adjust` sem tela e as telas de pedido, pós-venda, orçamento e usuários sem as chaves. `r118-refund-emails.test.ts` passa: o registro mostra os três e-mails, e os `it.fails` (comportamento desejado) passam porque o problema existe. |
| [`after.log`](after.log) | Os mesmos testes passam (15), mais todos os testes de config e de componentes do painel, inclusive os que leem as telas (#53, #55, #57). `r118` igual (registro). Typecheck e lint. E2E com build de produção: na 1ª rodada, 1 seletor do `r37` passou a pegar os itens do painel e foi corrigido; na 2ª, os da lista de telas deram 73/73 e o `checkout-pro` 11/11. |

## O que os testes garantem daqui para frente

- **Toda server action exportada do painel está classificada** em `config/admin-action-impact.ts`: chave do painel ou
  `{ fora: motivo }`. Uma action nova sem classificação faz o teste falhar — são as "situações futuras".
- **Nenhuma chave fica solta:** toda chave do config serve a alguma action e aparece em alguma tela do painel.
- **Os textos A1–A5 continuam iguais ao código**, e as ações que só consultam ou registram não ganham o alarme de
  "irreversível".

## Capturas

As capturas ficam na pasta da coordenação `capturas/impacto/`, fora do repositório. São 34 telas, cada uma numa pasta com
`computador.png` (página inteira, blocos abertos), `celular.png` (390 px, a partir do 1º painel) e um `LEIA-ME.md` com o
que conferir e a lista dos painéis da tela. Os dados são fictícios, criados pelos serviços no banco de capturas:
orçamentos, uma exceção "pago sem estoque" e duas importações da planilha de teste.

Na tela de integrações, o servidor das capturas usou credenciais **falsas** do Mercado Livre, só para mostrar o formulário
de conexão; nada foi chamado no ML.
