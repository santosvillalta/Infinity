# Prazo de despacho padrão editável no painel

Arquiteto 18, 01/11/2026. Pedido do dono (31/10/2026, pela coordenação): "deixa também modificável a parte do prazo caso eu queira
modificar o tempo para despacho". Contexto: ele despacha tudo no mesmo dia.

## 1. Como era
O prazo de despacho padrão da loja é o setting `shipping.default_lead_time_days` (seed: `2`, rótulo "PROVISÓRIO"). **Nenhuma tela o
editava**: só o banco. Ele vale para todo produto SEM prazo próprio (`products.lead_time_days`, campo "Prazo para despachar" em
Produtos → Frete e medidas, que continua por produto, para os itens sob encomenda). Quem lê: página do produto ("Envio em até N dias úteis"),
e-mail de pagamento aprovado, prazos internos do painel (aviso de venda, Operação, atrasos) e, com o #190, o checkout, o pedido e os e-mails.

## 2. O que muda
- Painel → **Frete** → seção **"Prazo para despachar"**: campo "Prazo de despacho padrão (dias úteis)", 0 a 60, inteiro.
  **0 = no mesmo dia**: nenhum prazo de despacho é somado; o cliente vê só o prazo da transportadora. A página do produto deixa de mostrar
  "Envio em até N dias úteis" para os produtos sem prazo próprio.
- Grava pelo `updateSetting` (auditoria `setting.updated`, com antes e depois e quem mudou). Pede o **código de confirmação** (como as
  outras ações de frete: o prazo é o que a loja PROMETE ao cliente) e tem painel de impacto (`shipping.dispatch_days`).
- Pedidos já feitos não mudam: com o #190, o prazo prometido fica gravado no pedido.
- Sem migration (o setting já existe).

## 3. Cenários
| Cenário | Comportamento |
|---|---|
| Vazio, negativo, fracionário, texto, acima de 60 | recusado com mensagem; nada muda |
| Sem permissão `settings.write` | recusado |
| Sessão roubada | precisa do código do celular (2º fator) |
| Setting com valor antigo fora do formato | o campo aparece vazio, com aviso "ainda não foi definido" |
| Produto com prazo próprio | continua com o dele (sob encomenda) |
| Prazo interno com 0 | o painel não marca atraso de despacho para esses pedidos (como já acontecia com 0) |

## 4. Rollback
Reverter o commit. O valor gravado continua no setting e segue valendo (só deixa de ter tela).

## 5. Testes
`tests/db/arq18-prazo-despacho-painel.test.ts` (antes: a função não existia — `docs/evidence/arq18-prazo-despacho-painel/before.log`;
depois: 3/3); `config/__tests__/admin-step-up.test.ts`, `admin-action-impact.test.ts`, `src/components/admin/__tests__/frete-page.test.ts`.
Captura da tela para o "sim" do dono.
