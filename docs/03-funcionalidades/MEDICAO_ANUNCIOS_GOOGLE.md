# Medição das vendas dos anúncios do Google (Arquiteto 40 — R-220)

> [Índice da documentação](../README.md) › Funcionalidades
> Pedido do dono (17/11/2026): "depois queria investir em anúncios" / "pode fazer a medição dos anúncios". Antes de gastar com o
> Google Shopping, o site precisa **medir as vendas que vêm dos anúncios** (conversão do Google Ads) — **sem** quebrar a LGPD.
> Estado: **tudo DESLIGADO por padrão**. Sem o código de conversão (`AW-…`) no painel, nada do Google carrega, nada é gravado
> e nenhum cookie de marketing existe. Guia do dono: [`GUIA_ANUNCIOS_GOOGLE.md`](GUIA_ANUNCIOS_GOOGLE.md).

## 1. O que muda (resumo para quem não é técnico)

1. **Faixa de cookies** (aceitar / recusar, com o mesmo destaque; nada pré-marcado). Só aparece quando o dono liga a medição.
   A escolha fica guardada por 6 meses e pode ser mudada em **Rodapé → "Preferências de cookies"**.
2. **Etiqueta do Google Ads** com *Consent Mode v2*: nasce com tudo `denied`; o script do Google **só é baixado depois do "Aceitar"** e
   **só nas páginas da lista fechada**: vitrine, categoria, produto, busca, carrinho e a página do pedido (esta só para contar a venda). Nunca
   no checkout, na conta, no login, em links de e-mail com token (`/conta/…`, `/avaliar/…`) nem no painel. O "Aceitar" libera **só**
   `ad_storage` e `ad_user_data` (medir a venda do anúncio); remarketing (`ad_personalization`) e analytics ficam **negados**.
3. **Venda medida uma vez só**, na página do pedido, **só com o pagamento aprovado**: valor, moeda BRL e um código de pedido
   **embaralhado**. O Google recebe a página **sem o que vem depois do "?"** e a página do pedido como `/pedido` (sem o id). Nome, e-mail,
   telefone, CPF e endereço **nunca** vão ao Google.
4. **CSP**: só os endereços do Google estritamente necessários, só nas páginas da loja (o painel, o `/checkout` e o `/api` não ganham nada).
5. **Painel › Integrações › "Anúncios do Google"**: o dono cola o código e o rótulo (**ligar ou trocar pede o código do celular**; **desligar não pede**).

## 2. Como funciona

| Peça | Onde | Regra |
|---|---|---|
| Configuração | tabela `settings` (`ads.google_conversion_id`, `ads.google_purchase_label`), sem migration (a 1ª gravação cria a linha, como o teto do estoque) | `AW-` + 6 a 12 dígitos; rótulo `[A-Za-z0-9_-]{8,64}`. Valor fora do formato = **desligado** (validado na gravação e na leitura) |
| Consentimento | cookie próprio `infinity_consent` (`granted`/`denied`, só guarda a escolha, 180 dias, `httpOnly`, `SameSite=Lax`) | sem escolha = nada carrega. Sinal do navegador (Sec-GPC / DNT) sem escolha própria = recusado, sem faixa |
| Etiqueta | `GoogleAdsTag` → `syncGoogleAds` (cliente) | só com `granted` e só na **lista fechada** (`adsPagePath`: `/`, `/c`, `/p`, `/buscar`, `/carrinho`, `/pedido/*`). Ordem fixa: `consent default` (tudo `denied`) → `consent update` (`ad_storage` e `ad_user_data` `granted`; `ad_personalization` e `analytics_storage` `denied`) → `js` → `config` com `page_location`/`page_referrer` sem query e `allow_ad_personalization_signals: false` |
| Sair da lista | mesmo componente, a cada troca de página | se o Google já estava carregado e a navegação interna (ex.: carrinho → checkout) vai para **fora da lista**, a página **recarrega**: o script sai da memória e nunca fica com acesso ao formulário de dados pessoais |
| Venda | `PurchaseConversionEvent` na página `/pedido/[id]` | pedido **pago** (`paid`, `preparing`, `shipped`, `delivered`), `paidAt` nos últimos 7 dias, canal do site, valor > 0, acesso ao pedido já provado pela própria página |
| Valor | produtos menos desconto do cupom (**sem frete**) | o frete não é receita de produto e a loja subsidia parte dele |
| `transaction_id` | `HMAC-SHA256(segredo do servidor, "purchase-conversion:v1:" + id do pedido)`, 32 hex | não reversível, não enumerável, não é dado pessoal; o Google também deduplica por ele |
| Uma vez só | marca na memória (na hora) + `localStorage`/`sessionStorage` **só depois que o script do Google carregou** (`onload`) + dedupe do Google pelo `transaction_id` | recarregar a página não conta de novo; se o Google for barrado (CSP, bloqueador) nada fica marcado e a venda ainda pode ser contada na próxima carga |
| Documento nascido fora da lista | `bornOutside` (entrada de navegação do navegador) | o documento que nasceu no `/checkout` tem a CSP sem o Google; ao chegar no `/pedido` pelo redirect do checkout (sem nova carga) a página **recarrega** já com a CSP certa e o evento sai (N-1) |
| Recusar depois | o **navegador** apaga os cookies do Google (`_gcl_*`, `_gac_*`, `_ga*`, no domínio e nos domínios-pai) e as marcas `infinity_ads_conv_*`, e recarrega a página (o script já baixado sai da memória). O servidor só apaga os cookies "só deste endereço" que chegarem na requisição (não consegue apagar os do domínio-pai) | |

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
| Aceitou na vitrine, vai ao carrinho e ao **checkout** pelo link interno | a etiqueta estava carregada: ao entrar no `/checkout` a página **recarrega** (carga completa, sem o script) e a CSP do checkout **não tem** o Google (o navegador barraria mesmo assim) |
| Abre pelo e-mail `/conta/nao-fui-eu?t=…`, `/avaliar/<token>` ou `/minha-conta/pedidos/<n>` | fora da lista fechada: **nada do Google carrega**, então nenhuma URL com token ou número do pedido sai da loja |
| Quem tem a sessão do painel roubada troca o `AW-` por um próprio | **ligar ou trocar pede o código do celular** (`ads.google_tag`); só desligar é livre. Fica na auditoria |

**Limite conhecido:** quem ignora a faixa e navega não é medido (o Google só guarda o clique do anúncio — `gclid` — se a etiqueta
carregar, e ela só carrega com "Aceitar"). É o preço de "nada antes do consentimento". Quem aceita na própria página de chegada é medido.

**Limites conhecidos da revisão forte (#233) — o código não controla:** (a) as opções **"conversões otimizadas"** e **"coleta de dados
fornecidos pelo usuário"** do próprio Google Ads (painel do Google, não do site): ligadas, a etiqueta passa a ler e-mail/telefone do que
estiver na página. O dono as deixa **DESLIGADAS** (passo no guia). A lista fechada de páginas e o fim da etiqueta no checkout reduzem a
superfície, mas não substituem essa conferência. (b) A confirmação do `gclid` com a URL saneada deve ser conferida no **Tag Assistant /
Diagnóstico do Google Ads** depois de ligar (o código não fala com o Google nos testes). (c) `ad_user_data` fica `granted` porque o Google o
exige para contar a conversão; se o dono preferir negá-lo, as conversões passam a ser só **modeladas** (menos precisas).

**Rerrevisão do delta (87a4a3b7), aprovada com resíduo:** N-1 (venda perdida quando o `/pedido` abre por navegação interna vinda do `/checkout`) corrigida com a recarga do documento nascido fora da lista e a marca só depois do `onload`; N-6 (`page_location` também por `gtag('set')`) feito. **Resíduos (R-220):** N-2 (a recarga acontece depois do desenho; interceptar antes pediria `<a href>` nos links do carrinho), N-3 (a guarda depende do componente continuar montado quando a configuração falha ou o dono desliga na hora), N-7 (recarga ao sair da lista, p.ex. rodapé › Privacidade). **Antes de anunciar:** conferir no Tag Assistant que a URL chega sem query e que o `_gcl_aw` nasce com o `gclid` da URL de chegada (a `page_location` vai sem query).

## 4. Rollback (do mais rápido ao mais completo)

1. **Desligar na hora, sem deploy, sem código do celular:** Painel › Integrações › "Anúncios do Google" › **Desligar a medição** (ou esvaziar os dois campos e salvar, que pede o código). Na próxima página, nenhum script,
   nenhuma faixa, nenhum evento. Cookies já gravados no navegador das pessoas expiram sozinhos ou saem quando elas recusam.
2. **Voltar o código:** reverter o merge do PR (não há migration; a linha em `settings` fica órfã e inofensiva).
3. A CSP volta ao que era com o mesmo revert (os domínios do Google só existem no código novo).
Não há dado de pedido, pagamento ou estoque para desfazer.

## 5. Testes (escritos antes do código)

- `src/modules/conversion-measurement/__tests__/` — consentimento (cookie, sinal do navegador), formato do ID/rótulo, cliente do Google (nada sem
  consentimento, ordem do Consent Mode, evento uma vez só, sem dado pessoal), CSP.
- `tests/db/conversion-measurement.test.ts` — pedido pago/aguardando/cancelado/antigo/de outro canal, `transaction_id` estável e sem o id do
  pedido, valor sem frete e com desconto, configuração gravada pelo painel (permissão e auditoria), desligado sem ID.
- `config/__tests__/next-config-csp.test.ts`, `ads-csp.test.ts` e `security-headers` — Google só na loja; painel, **checkout e API** sem nenhum endereço do Google.
- Revisão forte do #233 (rodada 2): lista fechada de páginas e `page_location`/`page_referrer` sem query/id (`google-ads-client.test.ts`, `consent-and-config.test.ts`); carrinho → checkout recarrega (`syncGoogleAds`); consentimento reduzido; ligar/trocar com código do celular (`admin-step-up.test.ts`); papel só com `integrations.write` (`tests/db/conversion-measurement.test.ts`).

## 7. Revisão forte (Opus) do #233 e o que mudou (rodada 2)
Reprovado em 8aacfe03 com 2 ALTA, 3 MÉDIA e 8 BAIXA; tudo corrigido no mesmo PR, exceto o que está registrado como resíduo no R-220.
- **A-1** (URL inteira ao Google): lista fechada de páginas; `page_location`/`page_referrer` sem query e `/pedido/<id>` → `/pedido`.
- **A-2** (etiqueta viva no checkout): recarga ao sair da lista + CSP sem Google em `/checkout` e `/api`.
- **M-1**: só `ad_storage`/`ad_user_data`; `ad_personalization`/`analytics_storage` negados. **M-2**: ligar/trocar pede o código (`ads.google_tag` com `stepUp`); desligar é uma ação própria (`ads.google_tag_off`). **M-3**: resíduo no R-220 e passo no guia.
- **B-2**: permissões `integrations.write` + `settings.write` declaradas. **B-3**: o HMAC usa o segredo do servidor já existente (`serverSecret`), sem cópia. **B-5**: comentário corrigido e marcas `infinity_ads_conv_*` limpas ao recusar. **B-4 (parcial)**: o foco volta ao conteúdo; as duas faixas em sequência ficam como resíduo (pedem aprovação visual). **B-7**: textos do painel, do catálogo, da política e do guia agora dizem exatamente o que o código faz. **B-1/B-6/B-8**: resíduos (R-220).

## 6. Referências
Risco **R-220** (`RISK_REGISTER.md`). CSP: lista de domínios do guia do Google "Use Tag Manager with a Content Security Policy"
(seção Google Ads). Política de privacidade: `coordenacao\politicas\pronto-para-colar\privacidade-cookies-anuncios.txt` (colar antes de ligar).
