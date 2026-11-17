# Medição das vendas dos anúncios do Google (Arquiteto 40 — R-220)

> [Índice da documentação](../README.md) › Funcionalidades
> Pedido do dono (17/11/2026): "depois queria investir em anúncios" / "pode fazer a medição dos anúncios". Antes de gastar com o
> Google Shopping, o site precisa **medir as vendas que vêm dos anúncios** (conversão do Google Ads) — **sem** quebrar a LGPD.
> Estado: **tudo DESLIGADO por padrão**. Sem o código de conversão (`AW-…`) no painel, nada do Google carrega, nada é gravado
> e nenhum cookie de marketing existe. Guia do dono: [`GUIA_ANUNCIOS_GOOGLE.md`](GUIA_ANUNCIOS_GOOGLE.md).

## 1. O que muda (resumo para quem não é técnico)

1. **Faixa de cookies** (aceitar / recusar, com o mesmo destaque; nada pré-marcado). Só aparece quando o dono liga a medição.
   A escolha fica guardada por 6 meses e pode ser mudada em **Rodapé → "Preferências de cookies"**.
2. **Etiqueta do Google Ads** com *Consent Mode v2*: nasce com tudo `denied`; o script do Google **só é baixado depois do "Aceitar"**.
3. **Venda medida uma vez só**, na página do pedido, **só com o pagamento aprovado**: valor, moeda BRL e um código de pedido
   **embaralhado** (nunca o número do pedido nem o id interno). Nome, e-mail, telefone, CPF e endereço **nunca** vão ao Google.
4. **CSP**: só os endereços do Google estritamente necessários, só nas páginas da loja (o painel não ganha nada).
5. **Painel › Integrações › "Anúncios do Google"**: o dono cola o código e o rótulo; esvaziar = desligar.

## 2. Como funciona

| Peça | Onde | Regra |
|---|---|---|
| Configuração | tabela `settings` (`ads.google_conversion_id`, `ads.google_purchase_label`), sem migration (a 1ª gravação cria a linha, como o teto do estoque) | `AW-` + 6 a 12 dígitos; rótulo `[A-Za-z0-9_-]{8,64}`. Valor fora do formato = **desligado** (validado na gravação e na leitura) |
| Consentimento | cookie próprio `infinity_consent` (`granted`/`denied`, só guarda a escolha, 180 dias, `httpOnly`, `SameSite=Lax`) | sem escolha = nada carrega. Sinal do navegador (Sec-GPC / DNT) sem escolha própria = recusado, sem faixa |
| Etiqueta | `GoogleAdsTag` (cliente) | só com `granted`; **nunca** em `/checkout`; ordem fixa: `consent default denied` → `consent update granted` → `js` → `config` |
| Venda | `PurchaseConversionEvent` na página `/pedido/[id]` | pedido **pago** (`paid`, `preparing`, `shipped`, `delivered`), `paidAt` nos últimos 7 dias, canal do site, valor > 0, acesso ao pedido já provado pela própria página |
| Valor | produtos menos desconto do cupom (**sem frete**) | o frete não é receita de produto e a loja subsidia parte dele |
| `transaction_id` | `HMAC-SHA256(segredo do servidor, "purchase-conversion:v1:" + id do pedido)`, 32 hex | não reversível, não enumerável, não é dado pessoal; o Google também deduplica por ele |
| Uma vez só | marca no navegador (`localStorage`, com reserva em `sessionStorage` e memória) + dedupe do Google pelo `transaction_id` | recarregar a página não conta de novo |
| Recusar depois | apaga os cookies do Google (`_gcl_*`, `_gac_*`, `_ga*`) no servidor e no navegador e recarrega a página (o script já baixado sai da memória) | |

## 3. Análise de impacto (CLAUDE.md: pós-pagamento = alto risco)

**Não muda:** checkout, pagamento, estorno, estoque, reserva, pedido, valor cobrado. A página do pedido ganha **leitura** do status
(`status`, `paidAt`, subtotal, desconto) por uma função nova do módulo `conversion-measurement`; nenhuma escrita. `getOrderConfirmation` não foi tocado.

**Risco novo (R-220):** terceiro (Google) recebendo dados de navegação e a venda. Controles: consentimento antes de qualquer script;
`transaction_id` embaralhado; sem dado pessoal; CSP estreita; desligado por padrão; política de privacidade com a frase pronta (o dono cola **antes** de ligar).

| Cenário de falha | Resultado |
|---|---|
| Clique duplo em "Aceitar" / "Recusar" | a ação é idempotente (grava o mesmo cookie) |
| Recarregar a página do pedido | não conta de novo (marca local + `transaction_id` igual) |
| Duas abas / outro aparelho do mesmo pedido | o `transaction_id` é igual; o Google conta uma vez só (limite: depende do Google) |
| Pagamento ainda não aprovado, pendente ou **desconhecido** | status continua `awaiting_payment` ⇒ **nenhum evento** (nunca "pago por suposição") |
| Pedido cancelado ou estornado | nenhum evento. Venda já medida e estornada depois **não** é desfeita no Google (ajuste de conversão fica pós-lançamento) |
| Pedido pago há mais de 7 dias | nenhum evento (a página não vira uma segunda contagem) |
| Acesso de outra pessoa ao pedido | a página já redireciona sem a permissão; o evento só nasce depois disso |
| Google fora do ar / bloqueador de anúncios | a loja funciona igual (nada espera o Google); só deixa de medir |
| Banco de dados fora do ar ao ler a configuração | trata como desligado (a loja não cai) |
| Tentativa de gravar um ID malicioso no painel | recusado pelo formato; o ID só entra como texto em `?id=` e no `send_to` |
| Navegador manda Sec-GPC/DNT | recusado, sem faixa; só uma escolha explícita no rodapé liga |

**Limite conhecido:** quem ignora a faixa e navega não é medido (o Google só guarda o clique do anúncio — `gclid` — se a etiqueta
carregar, e ela só carrega com "Aceitar"). É o preço de "nada antes do consentimento". Quem aceita na própria página de chegada é medido.

## 4. Rollback (do mais rápido ao mais completo)

1. **Desligar na hora, sem deploy:** Painel › Integrações › "Anúncios do Google" › esvaziar o código › Salvar. Na próxima página, nenhum script,
   nenhuma faixa, nenhum evento. Cookies já gravados no navegador das pessoas expiram sozinhos ou saem quando elas recusam.
2. **Voltar o código:** reverter o merge do PR (não há migration; a linha em `settings` fica órfã e inofensiva).
3. A CSP volta ao que era com o mesmo revert (os domínios do Google só existem no código novo).
Não há dado de pedido, pagamento ou estoque para desfazer.

## 5. Testes (escritos antes do código)

- `src/modules/conversion-measurement/__tests__/` — consentimento (cookie, sinal do navegador), formato do ID/rótulo, cliente do Google (nada sem
  consentimento, ordem do Consent Mode, evento uma vez só, sem dado pessoal), CSP.
- `tests/db/conversion-measurement.test.ts` — pedido pago/aguardando/cancelado/antigo/de outro canal, `transaction_id` estável e sem o id do
  pedido, valor sem frete e com desconto, configuração gravada pelo painel (permissão e auditoria), desligado sem ID.
- `config/__tests__/next-config-csp.test.ts` e `security-headers` — Google só na loja; painel intacto.

## 6. Referências
Risco **R-220** (`RISK_REGISTER.md`). CSP: lista de domínios do guia do Google "Use Tag Manager with a Content Security Policy"
(seção Google Ads). Política de privacidade: `coordenacao\politicas\pronto-para-colar\privacidade-cookies-anuncios.txt` (colar antes de ligar).
