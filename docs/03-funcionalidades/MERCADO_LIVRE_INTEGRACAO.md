# Integração com o Mercado Livre — planejamento (3 etapas)

> [Índice da documentação](../README.md) › **Funcionalidades**

> **Estado (12/11/2026): Etapa 1 EM IMPLEMENTAÇÃO** — PR E1-a ("Conectar com o Mercado Livre": OAuth, conta esperada, trava da
> renovação, balde de taxa) pronto para revisão; E1-b (anúncios e vendas no painel — §20) e o PR C (avisos do ML por webhook) a seguir; o registro automático no Financeiro é o E1-c do plano (§10).
> Planejamento original: O dono pediu e aprovou começar pelo planejamento ("sim", 31/10/2026).
> Autor: Arquiteto 17, 31/10/2026, base `main` = `59a31be4`.
> Este é o **documento de impacto e rollback escrito antes de implementar** (CLAUDE.md, regra "Segurança e dinheiro vêm antes
> de prazo", item 3) das três etapas. Cada PR de implementação atualiza a sua seção, escreve o teste que falha antes e passa
> pela revisão independente (`infinity-reviewer`; na Etapa 2 e na 3 também `infinity-financial-review`; nas três
> `infinity-security-review`, porque há OAuth, webhook, segredo e dado pessoal do comprador).
> Telas novas só com o "sim" do dono, item por item, depois de ver as prévias.
> **Decisões do dono de 31/10/2026** (D-1 a D-11) estão na §14 e já foram aplicadas no texto. A mais importante é a D-6: os
> anúncios com 9.999 são de **revenda sob encomenda, sem estoque físico** → a Etapa 2 vale **só** para o que tem estoque
> físico (§7.0).
> Riscos novos: **R-158 a R-174** (§12), números reservados pela coordenação em 31/10/2026 (eram R-PROVISÓRIO-1 a 17, na
> mesma ordem). As linhas entram no `RISK_REGISTER.md` no PR de implementação de cada etapa.
> **Revisão independente** (Fable 5.1, em `ae3105d3`): APROVADO COM RESSALVAS (0 bloqueante, 2 altas, 8 médias, 9 baixas).
> As correções estão no texto, cada uma marcada com o código do achado (A-1, A-2, M-1…M-8, B-1…B-9); resumo na §17.
> **Rerrevisão** (em `9d93f118`, integrado no PR #182): APROVADO COM RESSALVAS (0 bloqueante, 0 alta, 2 médias, 3 baixas);
> M-R1, M-R2, B-R1, B-R2 e B-R3 aplicados num PR de documentação seguinte; resumo na §18.

---

## 1. Resumo para o dono (linguagem simples)

Você já vende no Mercado Livre (ML) e agora tem a loja própria. Hoje são **dois balcões separados**: o que vende num não
aparece no outro, e o estoque é contado à parte. O plano liga os dois em **três etapas**, uma de cada vez, cada uma com
um interruptor que começa **desligado**:

| Etapa | O que você ganha | O que o sistema faz no ML | Risco |
|---|---|---|---|
| **1. Ver** | Os anúncios e as vendas do ML aparecem no painel da Infinity, sozinhos, sem planilha | **Só lê.** Não muda nada no ML | Baixo |
| **2. Estoque único** | Para as peças que você **tem na prateleira**: um estoque só. Vendeu no site, o ML baixa; vendeu no ML, o site baixa. A mesma peça não é vendida duas vezes. As peças **sob encomenda** (você compra do fornecedor quando vende) ficam de fora — ganham só o botão "fornecedor sem a peça" (§7.0) | Muda **só a quantidade** dos anúncios que você ligar, um a um | **Alto** (estoque) |
| **3. Preço e anúncios** | Mudar o preço, pausar e reativar anúncios do ML pelo painel da Infinity | Muda preço e situação dos anúncios que você ligar | **Alto** (dinheiro) |

Regras que valem nas três:

- **O dinheiro das vendas do ML continua todo no ML/Mercado Pago.** A Infinity nunca cobra, estorna nem devolve venda do ML.
  Ela só **registra** a venda para o estoque e o Financeiro. Cancelamento, devolução e mediação continuam no painel do ML.
- **A chave do app nunca passa pelo chat.** Você cola no servidor com o `infinity-segredo` (como fez com o Mercado Pago e o
  Melhor Envio). A conexão da conta é feita clicando em "Conectar com o Mercado Livre" no painel e autorizando no site do ML.
- **Na dúvida, o lado seguro:** se a Infinity não tiver certeza do estoque, ela **anuncia menos** (ou zero) no ML, nunca mais.
  Se não tiver certeza de uma venda, ela **segura a peça** e mostra um aviso para você decidir.
- Nada liga sozinho. Cada anúncio do ML é ligado **um por um** por você (ou todos de uma vez, se você decidir — §14).

**O que você precisa fazer agora:** só responder às perguntas de sim/não da §14. O app de desenvolvedor no ML (§13) só
precisa ser criado quando a Etapa 1 for implementada.

---

## 2. O que já existe hoje (conferido no código, `main` `59a31be4`)

A premissa "nada foi implementado" **não é exata**: a Etapa 20 deixou uma leitura parcial pronta. Pelo caminho normal ela não
pode ter sido ligada no servidor (o `infinity-segredo` ainda não aceita `ML_CLIENT_ID`/`ML_CLIENT_SECRET`; o servidor em si
não foi conferido por este documento), e ela tem lacunas que impedem usá-la como está.

| Peça | Onde | Situação |
|---|---|---|
| Canal `mercado_livre`, modo `read_only`, sync de preço e estoque **desligados** | `config/channels.ts`; `sales_channels.sync_price_enabled/sync_stock_enabled` (padrão `false`) | Existe |
| Porta **só de leitura** `SalesChannelReader` (conta, anúncios, pedidos; erros normalizados) | `src/modules/marketplace/ports/sales-channel.ts` | Existe. Não tem método de escrita (de propósito) |
| Adapter `MercadoLivreChannel` (`/oauth/token` refresh, `/users/me`, `/users/{id}/items/search`, `/items?ids=`, `/orders/search`), timeout 8 s, 401/403/429/5xx tratados | `src/integrations/marketplace/mercadolivre/mercadolivre-channel.ts` | Existe |
| Service: tokens cifrados (AES-256-GCM, `APP_ENCRYPTION_KEY`) em `integrations.config_encrypted`; "Atualizar anúncios" grava só dado externo em `marketplace_listings`; "Buscar pedidos" vira **prévia** na Importação (a pessoa confirma) | `src/modules/marketplace/marketplace.service.ts`, `src/modules/imports/imports.service.ts` | Existe |
| Tela **Integrações** (estado, conta, contagens, botões) e **Desempenho por canal → Mercado Livre** | `src/app/(admin)/admin/integracoes/`, `src/app/(admin)/admin/canais/[canal]/` | Existe |
| `marketplace_listings.stock_policy` (`shared`/`fixed`) e `stock_offset` | `prisma/schema.prisma` | Colunas existem, **nada usa** |
| Prontidão `MERCADO_LIVRE` (sempre READY; diz se há credencial) | `src/modules/ops/readiness.ts` | Existe |

Lacunas que este plano fecha:

1. **Não há OAuth de verdade.** A tela pede para **colar o access token e o refresh token** num formulário. Isso obriga
   alguém a tirar o token do ML na mão (e é por aí que token vaza para chat e print). → Etapa 1 troca por "Conectar com o
   Mercado Livre" (código de autorização + `state` + PKCE, §5.1).
2. **Renovação do token sem trava.** Duas leituras ao mesmo tempo renovam o token ao mesmo tempo; como o ML troca o
   refresh token a cada uso (§4), a segunda renovação pode **derrubar a conexão** (R-158).
3. **Não confere de quem é a conta.** Qualquer conta autorizada vira "a conta da loja" (inclusive um usuário de teste ou
   a conta pessoal). → `ML_EXPECTED_USER_ID`, como o `MP_EXPECTED_ACCOUNT_ID` do Mercado Pago (R-159).
4. **Sem notificações (webhook).** Tudo depende de clicar em "Buscar pedidos".
5. **Sem variações nem "Full".** O adapter lê `available_quantity` do anúncio inteiro e ignora `variations[]` e o tipo de
   logística. Para estoque isso é errado (§4).
6. **Venda do ML não mexe no estoque da Infinity.** `applyMercadoLivreSales` cria `channel_orders` (Financeiro) mas **nenhum**
   movimento de estoque. Hoje isso é correto (os estoques são separados); na Etapa 2 deixa de ser.
7. **Chave de idempotência dos pedidos pode não casar** entre a planilha antiga e a API. O sufixo `-A/-B` não é o problema
   (`baseOrderId()` o tira nos dois caminhos); a dúvida é se o número da planilha é o `order.id` ou o `pack_id` do ML. Se for
   o `pack_id`, a mesma venda pode entrar duas vezes no Financeiro (R-163).
8. A importação pela API grava `imported_from = "spreadsheet"` (`imports.service.ts`), o que confunde a origem.
9. O adapter usa o multiget **`/items?ids=`, em descontinuação desde 25/10/2026** (substituto `/items/bulk`), e, nos
   anúncios, lê o SKU **só** de `seller_custom_field`, quando o oficial é o atributo `SELLER_SKU` (§4.5; nos pedidos a ordem já
   está certa: `seller_sku` antes). `seller_custom_field` continua documentado e pode ser o que o dono preencheu, então a
   correção é `SELLER_SKU` **com reserva** em `seller_custom_field` e selo "código divergente" quando os dois existirem e
   diferirem. Mesmo a leitura de hoje pode já estar falhando ou vinculando errado (R-171).
10. Outros achados da revisão no adapter atual: chama `/users/me` **a cada página** (uma chamada a mais por página);
    `listOrders` filtra por data de **criação**, então nunca veria um cancelamento ou pagamento posterior (o plano troca para
    data de atualização — §5.2); a tela Integrações chama o ML a cada abertura (§5.4).

O plano **reaproveita** tudo o que existe (porta, adapter, service, tabelas, telas) e acrescenta; não cria uma segunda fonte
de verdade.

---

## 3. Princípios (valem para as três etapas)

1. **Fonte única do estoque físico = Infinity** (`inventory_movements` − `stock_reservations`, já com kits pelas peças —
   R-135). O número do ML é **dado externo derivado**, nunca a verdade. Exceção: estoque **Full** fica no armazém do ML e
   **não** é estoque da Infinity (§7.4).
2. **Produto ≠ oferta ≠ anúncio** (`02-ARQUITETURA.md` §1). Um anúncio (ou uma variação dele) aponta para **uma oferta**
   (pacote de N unidades) de um produto. "Kit 1.000 pixels" consome 1.000 unidades base.
3. **Notificação do ML é só um "toque"**: nunca se confia no corpo. O sistema sempre **busca o recurso na API** com o próprio
   token e confere conta e aplicação (§5.3).
4. **Escrita no ML só por fila (outbox) com chave de idempotência, valor absoluto e releitura.** Resposta perdida = estado
   `unknown`, que **relê antes de tentar de novo**; nunca vira "falhou" nem "feito" por suposição.
5. **Interruptores desligados por padrão, em três níveis**: código (`config/channels.ts`, só muda por PR revisado — liga a
   capacidade), canal (`sales_channels.sync_*`, no painel, com 2FA) e anúncio por anúncio. Mais um **modo ensaio** que calcula
   e mostra o que faria, sem escrever. Desligar qualquer nível para a escrita na hora; ligar exige os três.
6. **Dinheiro do ML fica no ML.** Nenhum caminho deste plano chama estorno, cobrança ou saldo.
7. **Dado pessoal mínimo** do comprador do ML (só o necessário para separar o pedido; nada de documento, telefone ou e-mail
   que o ML já mascara), com a mesma guarda e limpeza do LGPD da loja (`R-08_*`).
8. **Arquitetura modular**: regra em `src/modules/marketplace`, chamada HTTP só em
   `src/integrations/marketplace/mercadolivre`, atrás de interfaces em `src/modules/marketplace/ports`. UI não importa
   Prisma nem adapter.

---

## 4. O que a documentação oficial do ML diz (conferido em 31/10/2026)

> Fonte: só páginas oficiais do ML para desenvolvedores, em pt-BR. Onde não deu para confirmar, está dito em §15. Os números
> (validade de token, prazos, limites) **precisam ser reconferidos** no dia da implementação: o ML muda a documentação sem aviso.

Base: `https://developers.mercadolivre.com.br/pt_br/…` (abreviado abaixo como `…/pt_br/`). A página antiga
`…/pt_br/registre-o-seu-aplicativo`, ainda citada na de autenticação, responde **404**.

### 4.1 Aplicativo e conta
- Criação no DevCenter Brasil (`https://developers.mercadolivre.com.br/devcenter/`, "Criar uma aplicação"). Campos: nome
  (único), nome curto, descrição (até 150 caracteres, aparece na tela de autorização), logo, **URLs de redirecionamento com
  HTTPS**, PKCE (opcional; **se ligado, vira obrigatório**), escopos (leitura; escrita), tópicos de notificação e "URL de
  retorno de notificações". Recebe-se `Client_Id` e `Secret_Key`. — [`…/pt_br/crie-uma-aplicacao-no-mercado-livre`](https://developers.mercadolivre.com.br/pt_br/crie-uma-aplicacao-no-mercado-livre)
- **No Brasil, só 1 aplicação** por conta, depois de incluir e validar os dados do titular; o ML recomenda conta de pessoa
  jurídica, do proprietário da solução. — mesma página; [`…/pt_br/validacoes-de-dados`](https://developers.mercadolivre.com.br/pt_br/validacoes-de-dados)
- Permissões funcionais escolhidas no app: "Usuários" (padrão), "Publicação e sincronização" (items, pictures, prices),
  "Vendas e envios" (orders, shipments, claims, returns), entre outras. — [`…/pt_br/permissoes-funcionais`](https://developers.mercadolivre.com.br/pt_br/permissoes-funcionais)
- O Secret pode ser renovado na hora ou agendado (até 7 dias, os dois valem até lá); **renovar o Secret invalida os tokens**. — páginas de criação e de autenticação.

### 4.2 OAuth
- Autorização: `https://auth.mercadolivre.com.br/authorization?response_type=code&client_id=…&redirect_uri=…` (+
  `code_challenge`/`code_challenge_method`, S256 recomendado). `redirect_uri` idêntico ao cadastrado, sem partes variáveis.
  O ML **não valida o `state`** — quem confere é o app. — [`…/pt_br/autenticacao-e-autorizacao`](https://developers.mercadolivre.com.br/pt_br/autenticacao-e-autorizacao)
- Quem autoriza precisa ser **administrador** da conta (operador/colaborador recebe `invalid_operator_user_id`). — mesma página.
- Troca: `POST https://api.mercadolibre.com/oauth/token` (form, parâmetros **no corpo**, nunca na URL), com `code_verifier`
  se PKCE. — mesma página; [`…/pt_br/desenvolvimento-seguro`](https://developers.mercadolivre.com.br/pt_br/desenvolvimento-seguro)
- `access_token` vale **6 h** (`expires_in: 21600`). `refresh_token`: **uso único** (cada renovação devolve outro; só o
  último vale), **6 meses** de validade; escopo `offline_access` é o que dá o refresh. Invalidam antes: troca de senha,
  renovação do Secret, revogação pelo usuário, **4 meses sem nenhuma chamada**, revogações internas (fraude, sessões), pendência
  de dados do vendedor (`invalid_grant`). Erros: `invalid_grant`, `invalid_client`, `local_rate_limited` (429),
  `unauthorized_application` (app bloqueado)… — mesma página.
- Token **no cabeçalho** `Authorization: Bearer`; renovar antes de vencer; segredos guardados cifrados. — [`…/pt_br/gestao-de-identidades-e-acessos-oauth-e-tokens`](https://developers.mercadolivre.com.br/pt_br/gestao-de-identidades-e-acessos-oauth-e-tokens)

### 4.3 Notificações
- POST JSON com `_id, resource, user_id, topic, application_id, attempts, sent, received` (+ `actions` nos tópicos novos).
  Tópicos que importam aqui: `orders_v2`, `items`, `user_products`, `stock-location`, `shipments`, `fbm_stock_operations`
  (Full), `post_purchase` (reclamações), `items_prices`. — [`…/pt_br/produto-receba-notificacoes`](https://developers.mercadolivre.com.br/pt_br/produto-receba-notificacoes)
- Responder **HTTP 200 em até 500 ms**; falhas repetidas podem **desativar os tópicos** (e o que chegar nesse período não vai
  para o histórico). Retentativas por **1 hora**; depois a notificação é excluída. Perdidas: `GET /missed_feeds?app_id=…`,
  guardadas **só 2 dias**. Recomendado: 200 na hora, fila, depois `GET` no `resource`. — mesma página.
- **Não há assinatura/HMAC.** O guia de segurança manda tratar a notificação como aviso, consultar a API com o próprio token
  e usar só os dados da API; HTTPS obrigatório; filtro por IP opcional (a lista de IPs publicada "pode mudar"). — [`…/pt_br/seguranca-de-aplicacoes`](https://developers.mercadolivre.com.br/pt_br/seguranca-de-aplicacoes)

### 4.4 Pedidos
- `GET /orders/{id}`; `GET /orders/search?seller=…` (filtros por status, tags, datas de criação/fechamento/**atualização**);
  paginação `offset/limit` (exemplo com 50). Pedidos disponíveis por **12 meses**; **na busca do vendedor os cancelados são
  filtrados** (cancelamento tem de ser visto por `GET /orders/{id}` ou pela notificação). — [`…/pt_br/gerenciamento-de-vendas`](https://developers.mercadolivre.com.br/pt_br/gerenciamento-de-vendas)
- Status: `confirmed, payment_required, payment_in_process, partially_paid, paid, partially_refunded, pending_cancel,
  cancelled, invalid`. **Pegadinha:** pedido "não concretizado" aparece cancelado no site, mas `confirmed` na API. O ML
  **desconta o estoque quando o pedido passa pela 1ª vez a `confirmed`/`paid`** (`date_closed`). Tag `fraud_risk_detected`: não
  enviar, cancelar. HTTP 206 + `X-Content-Missing` = resposta parcial. — mesma página.
- Itens: `item.id`, `item.variation_id`, `item.seller_sku`, `quantity`, `unit_price`, `sale_fee`; `pack_id` (carrinho: um
  pack com N pedidos — consultar `GET /packs/{pack_id}`). Comprador: os exemplos trazem **só `buyer.id`**; nome/telefone do
  destinatário só com chamada própria do envio. — mesma página; [`…/pt_br/gestao-packs`](https://developers.mercadolivre.com.br/pt_br/gestao-packs)
- Reclamações: `GET /post-purchase/v1/claims/search?…`. — [`…/pt_br/gerenciar-reclamacoes`](https://developers.mercadolivre.com.br/pt_br/gerenciar-reclamacoes)

### 4.5 Anúncios, variações e "User Products"
- `GET /users/{id}/items/search` (filtros `status`, `seller_sku`, `user_product_id`; limite máx. 100); acima de 1.000 anúncios,
  `search_type=scan` com `scroll_id` (expira em 5 min). — [`…/pt_br/itens-e-buscas`](https://developers.mercadolivre.com.br/pt_br/itens-e-buscas)
- **`/items?ids=` (multiget, máx. 20) está em descontinuação**; o substituto é `/items/bulk?ids=` (muda `code`→`status_code`
  e os atributos ganham prefixo `body.`). **O prazo de migração era 25/10/2026 — já passou** e o adapter atual usa o antigo
  (R-171). — mesma página.
- SKU correto = **atributo `SELLER_SKU`** (aparece em /items e /orders); `seller_custom_field` é outro campo. O adapter atual
  lê `seller_custom_field` (lacuna). — [`…/pt_br/variacoes`](https://developers.mercadolivre.com.br/pt_br/variacoes)
- Estados: `active`, `paused` (`out_of_stock` ou `paused_by_seller`), `closed`, `under_review`, `inactive`. Quantidade **0**
  pausa como `out_of_stock` e **> 0 reativa sozinho** (se o dono pausou como vendedor, não reativa). — [`…/pt_br/produto-sincronizacao-de-publicacoes`](https://developers.mercadolivre.com.br/pt_br/produto-sincronizacao-de-publicacoes)
- **User Products (UP):** `user_product_id` (MLBU…) é o produto físico no nível da variação; um UP pode estar em vários
  anúncios (agrupados por `family_id`); no modelo novo **cada variação é um anúncio** e quantidade, título etc. são
  **replicados de forma assíncrona** entre os anúncios do mesmo UP. Vendedor no modelo novo tem a tag `user_product_seller`.
  — [`…/pt_br/user-products`](https://developers.mercadolivre.com.br/pt_br/user-products), [`…/pt_br/preco-variacao`](https://developers.mercadolivre.com.br/pt_br/preco-variacao)

### 4.6 Estoque
- Anúncio simples: `PUT /items/{id}` com `available_quantity`. Modelo antigo com variações: `PUT` com `variations[]` — **as
  variações não enviadas no PUT são apagadas** (R-172). — [`…/pt_br/variacoes`](https://developers.mercadolivre.com.br/pt_br/variacoes)
- Estoque distribuído: `GET /user-products/{id}/stock` devolve `locations[]` e o cabeçalho **`x-version`**, obrigatório nas
  escritas desse recurso (sem ele 400; versão velha **409** ⇒ reler). Locais: `meli_facility` (**Full — não editável pela
  API**), `selling_address` (editável **só na Argentina e no Chile**, não no Brasil), `seller_warehouse` (multiorigem). Sem
  multiorigem, escreve-se por `PUT /items` e o ML replica entre os anúncios do mesmo UP. **Full** só aumenta enviando
  mercadoria pelo painel; estoque Full e local são independentes. — [`…/pt_br/estoque-distribuido`](https://developers.mercadolivre.com.br/pt_br/estoque-distribuido)
- Conta multiorigem: `PUT /user-products/{id}/stock/type/seller_warehouse` com `x-version`; aviso oficial: `PUT /items` com
  quantidade "pode retornar 200, mas não atualizar o estoque real". — [`…/pt_br/estoque-multi-origem`](https://developers.mercadolivre.com.br/pt_br/estoque-multi-origem), [`…/pt_br/gestao-de-estoque-multiorigem-user-products`](https://developers.mercadolivre.com.br/pt_br/gestao-de-estoque-multiorigem-user-products)

### 4.7 Preço
- `PUT /items/{id}` com `price`. **Com "automatização de preços" ativa no anúncio (desde 18/03/2026):** PUT só com preço ⇒
  **400 `item.price.not_modifiable`**; preço junto com outros campos ⇒ **200 com o preço ignorado** (aviso `cause_id 502`).
  — [`…/pt_br/automatizacoes-de-precos`](https://developers.mercadolivre.com.br/pt_br/automatizacoes-de-precos)
- Leitura: `GET /items/{id}/prices` e `GET /items/{id}/sale_price?context=channel_marketplace`; os campos `price`,
  `base_price`, `original_price` de /items **serão descontinuados**; `POST /items/{id}/prices/standard` "ainda não está
  disponível". Baixar o preço abaixo de uma oferta ativa **elimina a promoção**. Modelo antigo: o mesmo preço em todas as
  variações; no UP, preço por variação. — [`…/pt_br/api-de-precos`](https://developers.mercadolivre.com.br/pt_br/api-de-precos)

### 4.8 Logística, limites, testes e termos
- `me2` com `logistic_type`: `drop_off`, `xd_drop_off`, `cross_docking`, `self_service` (Flex), `fulfillment` (Full);
  `GET /users/{id}/shipping_preferences`; `GET /shipments/{id}` exige `x-format-new: true`. — [`…/pt_br/mercado-envios`](https://developers.mercadolivre.com.br/pt_br/mercado-envios), [`…/pt_br/gerenciamento-de-envios`](https://developers.mercadolivre.com.br/pt_br/gerenciamento-de-envios)
- **Limite de taxa: sem números publicados**; controle por Client ID e por endpoint; backoff exponencial com variação
  aleatória; aumento pedido à equipe comercial. Os termos permitem ao ML limitar e cobrar chamadas acima do limite. — [`…/pt_br/rate-limit-erro-429`](https://developers.mercadolivre.com.br/pt_br/rate-limit-erro-429), [`…/pt_br/termos-e-condicoes`](https://developers.mercadolivre.com.br/pt_br/termos-e-condicoes)
- **Não há sandbox**: testes em produção com **usuários de teste** (`POST /users/test_user`, até 10, só negociam entre si,
  título "Item de Teste – Por favor, NÃO OFERTAR!"); contas pessoais/de familiares proibidas para teste. — [`…/pt_br/realizacao-de-testes`](https://developers.mercadolivre.com.br/pt_br/realizacao-de-testes)
- Termos: o vendedor é o **Controlador** e o desenvolvedor o **Operador** dos dados pessoais; guardar só as cópias
  necessárias e eliminar quando não forem mais precisas; incidente de segurança comunicado ao ML (vulnerabilidade em até 24 h);
  conteúdo exibido atualizado a cada 24 h; proibido raspagem e repasse a terceiros; proibido mensagem automática/repetitiva
  ao comprador. — [`…/pt_br/termos-e-condicoes`](https://developers.mercadolivre.com.br/pt_br/termos-e-condicoes), [`…/pt_br/boas-praticas-para-usar-a-plataforma`](https://developers.mercadolivre.com.br/pt_br/boas-praticas-para-usar-a-plataforma)

### 4.9 Consequências para o desenho (resumo)
1. Escopos: Etapa 1 com o app configurado só com **leitura + `offline_access`**; **escrita** só quando a Etapa 2 for ligar.
   O escopo é **configuração do app no DevCenter**, não um parâmetro do pedido de autorização (não há `scope` por
   requisição): ligar a escrita = editar o app e reconectar (B-9).
2. Webhook só como aviso (§5.3); `missed_feeds` **a cada hora** (guarda 2 dias) e `poll` por **data de atualização** a cada
   10 min; cancelamentos conferidos por `GET /orders/{id}` dos pedidos abertos, porque a busca esconde cancelados.
3. **No Brasil, sem multiorigem, não há escrita de estoque com controle de versão** (`selling_address` não é editável em
   MLB): a corrida "envio × venda" se resolve com drenagem dos pedidos antes do envio + folga (§7.3). O `x-version` só vale
   se a conta for multiorigem.
4. Estoque por **UP** quando o vendedor estiver no modelo novo (uma escrita por UP, não por anúncio; o ML replica);
   modelo antigo com variações: **sempre enviar todas as variações** relidas na hora, ou nenhuma.
5. Preço: tratar "200 com preço ignorado" e `item.price.not_modifiable` como **não aplicado**; confirmar só relendo
   `/items/{id}/sale_price`.
6. Adapter atual precisa migrar para `/items/bulk` e `SELLER_SKU` (com reserva em `seller_custom_field`) **antes** de
   qualquer uso (R-171).
7. **Quantidade "referencial"** (M-6): a página `itens-e-buscas` diz que, nos recursos **públicos**, `available_quantity` vem
   em faixas (`RANGO_1_50` ⇒ 1, `RANGO_51_100` ⇒ 50…). **Não verificado** se, com o token do próprio vendedor, `/items/bulk`
   devolve o número exato. Até provar: o teste de contrato do E1-b lê um anúncio próprio com quantidade 7 e confere se volta 7;
   o espelho grava `external_stock_is_exact`; se vier em faixa, a conciliação e a confirmação de envio da Etapa 2 **não**
   comparam números (só "zero × não zero") e o painel mostra "quantidade aproximada do ML".

### 4.10 Conferência cruzada (pesquisador × revisão independente, B-8)

Duas leituras independentes da documentação oficial em 31/10/2026: a do pesquisador deste plano e a da revisão (Fable 5.1,
pelo navegador interno, 7 páginas).

**Confirmadas pelas duas:** access token 6 h; refresh de uso único, novo a cada renovação, 6 meses; 4 meses sem chamada
invalida; renovar o Secret invalida; administrador obrigatório (`invalid_operator_user_id`); PKCE opcional e obrigatório se
ligado, S256; `redirect_uri` exato; `invalid_grant`; `/items?ids=` descontinuado (prazo 25/10/2026) e `/items/bulk`
(`status_code`, `body.`); multiget máx. 20; `limit` máx. 100; `scan`/`scroll_id` 5 min; `SELLER_SKU` oficial em `/items` e
`/orders`; PUT de variações apaga a não enviada; `x-version` (400 sem, 409 velho); `selling_address` editável só em MLA/MLC;
`seller_warehouse` com `PUT /user-products/{id}/stock/type/seller_warehouse`; automatização de preço desde 18/03/2026 (400
`item.price.not_modifiable`; 200 com `cause_id 502`); busca do vendedor filtra cancelados; pedidos por 12 meses; 206 +
`X-Content-Missing`; `sale_fee`; `pack_id`; notificação: 200 obrigatório, retentativas por 1 hora, `missed_feeds` 2 dias,
fila recomendada, IPs publicados.

**Só o pesquisador achou (a revisão não reencontrou ou não leu a página) — tratar como "a reconferir" no PR que depender:**
"200 em até 500 ms"; "o ML não valida o `state`" (a página **recomenda** que o app confira — a conclusão é inferência
razoável); os tópicos `user_products`, `fbm_stock_operations`, `post_purchase`, `items_prices`; "o ML desconta o estoque no
1º `confirmed`/`paid` (`date_closed`)"; "não concretizado = `confirmed` na API"; tag `fraud_risk_detected`; "só 1 aplicação
por conta no Brasil"; "Secret agendado até 7 dias"; "sem sandbox / até 10 usuários de teste"; "campos de preço de `/items`
serão descontinuados"; "`POST /items/{id}/prices/standard` ainda não disponível"; "preço abaixo de oferta ativa elimina a
promoção". Nenhuma contradição foi encontrada; só itens não localizados.

---

## 5. Peças comuns às três etapas

### 5.1 Conectar a conta (OAuth 2.0 do ML)

Fluxo novo (substitui o formulário de colar token):

```
Painel › Integrações › [Conectar com o Mercado Livre]      (admin, 2FA, reautenticação — stepUp)
  → servidor cria `state` aleatório (32 bytes) + `code_verifier` (PKCE S256), guarda em ml_oauth_states (uso único, 10 min,
    amarrado ao usuário e à sessão do painel)
  → redireciona para https://auth.mercadolivre.com.br/authorization?response_type=code&client_id=…&redirect_uri=…&state=…
    &code_challenge=…&code_challenge_method=S256
  → o dono entra NA CONTA DA LOJA no ML e clica "Permitir"
  → ML volta em https://infinityled.com.br/api/integrations/mercadolivre/callback?code=…&state=…
  → servidor: confere `state` (existe, não usado, não vencido, mesmo usuário/sessão) → marca usado (UPDATE … WHERE used_at
    IS NULL, 1 linha) → troca code por token (POST /oauth/token, client_secret só no servidor) → GET /users/me
  → confere site_id == "MLB" e user_id == ML_EXPECTED_USER_ID; diferente ⇒ NÃO guarda e mostra "conta errada".
    Sem ML_EXPECTED_USER_ID (só na 1ª conexão): guarda, mostra o número da conta e o aviso "conta esperada não definida";
    nesse estado a escrita (Etapas 2 e 3) não liga (§13.4)
  → guarda tokens cifrados; auditoria `integration.connected` (sem token, nem parcial)
```

- **Onde fica cada segredo**
  - `ML_CLIENT_ID` e `ML_CLIENT_SECRET` (a chave do app): **só** no `.env.production` do servidor, colados pelo dono com
    `infinity-segredo` (o PR da Etapa 1 acrescenta os dois nomes à lista fechada de `scripts/deploy/definir-segredo.sh`, mais
    `ML_EXPECTED_USER_ID`, que não é segredo mas evita digitar no lugar errado). Nunca no chat, no repositório, em print, log
    ou auditoria.
  - `access_token` e `refresh_token` da conta: gerados pelo próprio ML no fluxo acima, **nunca vistos por pessoa**, guardados
    cifrados (AES-256-GCM com `APP_ENCRYPTION_KEY`, que também só existe no `.env.production`) em `integrations.config_encrypted`.
    É o mesmo desenho do Melhor Envio/Google. Não vão para o `.env` porque **mudam sozinhos** a cada renovação.
  - Honestidade (como em `IMPLANTACAO_SERVIDOR.md` §8): quem administra o servidor (sudo/docker) consegue ler o `.env` e,
    com a chave de cifra, os tokens.
- **Renovação (refresh)** com **trava única** (`pg_advisory_xact_lock` por provedor): só um processo renova por vez; os outros
  esperam e releem o token novo. O token novo é **gravado antes** de ser usado. Resposta perdida na renovação: relê o banco;
  se o refresh antigo já não vale (`invalid_grant`), estado **"Reconectar"** visível no painel e alerta por e-mail ao dono —
  sem laço de tentativas (R-158).
- Quem autoriza tem de ser **administrador** da conta do ML (§4.2). Renovar o Secret no ML, trocar a senha da conta ou
  ficar 4 meses sem chamar a API derruba a conexão: o painel mostra "Reconectar" (o job diário de anúncios mantém a conexão viva).
- Escopos: na Etapa 1 o **app é configurado** no DevCenter só com **leitura + `offline_access`** (o pedido de autorização não
  escolhe escopo); para a Etapa 2 o dono marca a escrita no app e **reconecta** (§4.9, §13.2).
- Prontidão: `MERCADO_LIVRE` hoje é sempre READY (correto enquanto só lê). Com qualquer escrita ligada (Etapa 2/3) e
  `ML_EXPECTED_USER_ID` ausente ou diferente da conta conectada, passa a **BLOCKED**.
- **Desconectar** apaga os tokens locais e orienta o dono a **revogar o app** no ML (Minha conta › Segurança › Aplicativos
  conectados — conferir o nome do menu no dia), porque apagar só do nosso lado não invalida o token no ML.
- O botão antigo "colar token" é **removido** na Etapa 1 (o service continua aceitando só o callback).

### 5.2 Fila e trabalhos (jobs) — revisto pela revisão independente (A-1)

**Como o worker é hoje (conferido):** `src/jobs/runner.ts` é uma lista fixa `JOBS[]` (`name`, `lockKey`, `everySeconds`),
rodada **em sequência** num laço único, com `pg_try_advisory_lock` por job. Os jobs de dinheiro da loja (`expire-reservations`
a cada 60 s, `payment-reminders` 60 s, `security-alerts` 60 s, `checkout-pro` e `reconcile-refunds` 120 s, `poll-payments`
300 s) dependem de o laço não parar. A tabela `jobs` do schema **não tem consumidor** no código. Logo: **nenhum job do ML pode
esperar o ML dentro do laço da loja.**

**Desenho escolhido:**

1. **Processo próprio para o ML: `worker-ml`** — mesmo `runner` (mesmo formato `JobDef`, mesma trava, mesmos logs), outra lista
   (`ML_JOBS`) e outro comando (`pnpm jobs:ml`), num serviço novo do `docker-compose.prod.yml`. Um ML lento ou fora do ar
   **não atrasa** um segundo os jobs da loja. Custo: um serviço a mais no compose (checklist de deploy da skill
   `infinity-secure-change` §3.1, smoke da imagem) e o balde de taxa passa a ser no banco (§5.4), porque agora há dois
   processos falando com o ML (app e `worker-ml`). Alternativa, se a coordenação preferir não mexer no compose: os jobs do ML
   no worker atual com **teto duro de 5 s por rodada** — funciona, mas a latência do ML vira a cadência do laço; não recomendo.
2. **Nada dorme dentro do processo.** Cada job é um **tick** curto: pega um lote limitado (por quantidade **e** por tempo —
   ex.: até 20 s por tick no `worker-ml`), processa e devolve. Espera é **dado**, não `sleep`: `429`/5xx/timeout gravam
   `next_attempt_at` (backoff exponencial com variação: 30 s, 1 min, 2 min… até 15 min) na linha do item, e o tick seguinte
   pula o que ainda não venceu.
3. **Inbox e outbox são tabelas varridas a cada tick** (não a tabela `jobs`):
   - `webhook_inbox` (provider `mercado_livre`, `processed_at IS NULL`, `next_attempt_at <= now()`);
   - `marketplace_stock_pushes` (Etapa 2) e `marketplace_price_changes` (Etapa 3) com `status in ('queued','unknown')`;
   - **coalescimento pela chave**: um índice único parcial `(variant_id) WHERE status = 'queued'` faz um evento novo
     **atualizar** a linha pendente em vez de criar outra; o valor enviado é recalculado na hora do envio (§7.3). O "espera
     5–10 s" do rascunho vira "a linha só é elegível 5 s depois de `updated_at`" — sem `sleep`.
4. **Varredura em fatias.** `ml.listings.scan` lê uma página por tick, com o cursor em `marketplace_sync_state`. Como o
   `scroll_id` vence em 5 min e não sobrevive a fatias, usa `offset`/`limit` (máx. 100) enquanto a conta tiver até 1.000
   anúncios (o caso da loja: 18 hoje); acima disso, a fatia é um `scan` inteiro dentro de um tick com teto de tempo, e
   se não couber, a varredura termina no dia seguinte (é só conferência).
5. **Prioridade:** escrita (estoque, preço) > notificações > `poll` > varredura. A varredura não roda se houver escrita pendente.

| Job (`ML_JOBS`) | `everySeconds` | O que faz por tick |
|---|---|---|
| `ml-inbox` | 15 | processa até N notificações elegíveis: busca o recurso na API e atualiza o espelho (§5.3) |
| `ml-stock-push` | 15 | Etapa 2: envia até N quantidades elegíveis (§7.3) |
| `ml-price-push` | 30 | Etapa 3: envia/relê até N preços (§8.3) |
| `ml-orders-poll` | 600 | `orders/search` por **data de atualização** desde o cursor − 15 min; relê por `GET /orders/{id}` um lote dos pedidos ainda abertos no espelho (a busca esconde cancelados — §4.4) |
| `ml-missed-feeds` | 3600 | pede ao ML as notificações que falharam (guardadas só 2 dias) e as grava na inbox |
| `ml-listings-scan` | 300 | uma fatia da varredura diária (§6.6, §7.6) |
| `ml-token-refresh` | 300 | renova se faltar < 30 min, com a trava única (§5.1) |

Os nomes do rascunho (`ml.notification.process`, `ml.stock.push`…) citados mais abaixo correspondem a estes ticks.

### 5.3 Notificações (webhook) — recebimento e verificação

- Rota: `POST /api/webhooks/mercadolivre` (fora do painel; precisa passar pela senha da porta da fase 0 como a do Mercado Pago —
  o `05-proxy.sh` ganha o caminho na Etapa 1).
- Responde **200 rápido** (o ML pede resposta imediata; o número "500 ms" veio da leitura do pesquisador e **não** foi
  reencontrado pela revisão — tratar como meta interna, não como regra oficial) depois de só **gravar** a notificação em `webhook_inbox` (`provider =
  'mercado_livre'`, `external_id` = hash de `topic|resource|sent` para descartar repetição idêntica). Nenhuma chamada ao ML
  dentro da requisição.
- **Verificação** (o ML não assina a notificação — §4): o corpo é tratado como **não confiável**.
  1. Recusa corpo > 8 KB, JSON inválido, `topic` fora da lista assinada, `resource` que não casa com o formato esperado
     (ex.: `^/orders/\d{1,20}$`, `^/items/MLB\d{1,15}$`) — impede SSRF e caminho arbitrário.
  2. Confere `application_id == ML_CLIENT_ID` e `user_id == conta conectada`; diferente ⇒ grava como `ignored` e não processa.
  3. O job **busca o recurso na API com o nosso token** e só confia no que a API devolveu (a conta do recurso tem de ser a
     nossa: `seller.id` do pedido / `seller_id` do anúncio).
  4. Limite por IP confiável (`CLIENT_IP_SOURCE`) para que uma enxurrada falsa não encha a fila; como o ML reenvia o que não
     recebeu e o `ml.orders.poll` cobre a lacuna, recusar em excesso não perde venda. A lista de IPs do ML **não** é usada
     para recusar (o próprio ML avisa que muda), só para marcar origem no registro.
  5. **Teto global, independente de IP** (M-5): sem `CLIENT_IP_SOURCE` configurado, todos os limites por IP ficam desligados
     (`readiness.ts`). Por isso há também um teto por minuto de notificações **não processadas** gravadas (ex.: 300/min); acima
     dele, responde 200 e **não grava** (contando no sinal de operação `recordOpsSignal`). O `poll` cobre o que for descartado.
  6. `webhook_inbox.signature_valid` é `NOT NULL`: para o ML grava-se sempre `false` (não há assinatura) e a coluna **nunca**
     é usada como prova de nada para esse provedor.
- Cuidado com a desativação: se a rota falhar muitas vezes (servidor fora, senha da porta barrando), o ML **desativa os
  tópicos** (§4.3). O painel mostra "avisos do ML parados" quando o `poll` acha venda que nenhuma notificação trouxe, e o guia
  do dono diz como reativar no DevCenter.
- Uma notificação falsa, no pior caso, faz o sistema **reler** um recurso nosso — nunca grava o conteúdo enviado.

### 5.4 Limites de taxa do ML

- **Balde no banco, não na memória** (M-4): o app (callback do OAuth, ações do painel) e o `worker-ml` chamam o ML, então um
  balde em memória não vê o outro processo (`CORE_PLATFORM_MAP`, item 4 dos acoplamentos: "rate limit e cache em memória
  assumem uma instância"). Uma linha por provedor (`ml_rate_bucket (provider PK, tokens, refilled_at)`) consumida numa
  **transação curta, com commit antes da chamada HTTP** (rerrevisão, B-R2): `UPDATE … SET tokens = tokens − 1 … WHERE tokens
  > 0 RETURNING` (ou `FOR UPDATE` + `COMMIT`), e só então a chamada. Nunca segurar a linha durante a chamada — serializaria app
  e `worker-ml` e prenderia uma conexão do pool pelos 8 s de timeout. Token consumido e chamada que falhou não devolvem o
  token (lado conservador); teto em `config/channels.ts` (`mercadoLivre.rateLimitPerMinute`, começando
  conservador — 60/min — porque o ML **não publica** números, §4.8; ajustar pelo que os 429 mostrarem).
- **O painel não chama o ML ao abrir página.** Hoje `getIntegrationStatus` chama `/users/me` a cada abertura de
  Integrações; passa a mostrar o espelho (`last_checked_at`, estado gravado pelo `worker-ml`). O app só chama o ML no callback
  do OAuth e em ações explícitas (que enfileiram, em vez de chamar direto, sempre que possível). O `user_id` vem da resposta do
  token e fica guardado: acabam as chamadas a `/users/me` **a cada página** que o adapter atual faz.
- `429` ⇒ respeita `Retry-After` (ou espera exponencial com variação aleatória: 30 s, 1 min, 2 min… até 15 min), gravada como
  `next_attempt_at` (§5.2 — nunca `sleep`), e **não** conta como falha do recurso. 5xx/timeout ⇒ mesma espera. Leituras em lote: `/items/bulk?ids=` (o `/items?ids=` está descontinuado; o tamanho máximo do
  lote no `bulk` não está publicado — começar com 20).
- Escrita (Etapas 2 e 3) tem prioridade sobre varredura: a varredura diária pausa se a fila de escrita tiver pendências.

### 5.5 Idempotência (resumo)

| Coisa | Chave | Efeito de repetir |
|---|---|---|
| Notificação | hash `topic|resource|sent` (`webhook_inbox` único) | ignorada |
| Pedido do ML no espelho | `(channel_id, external_order_id)` | atualiza a mesma linha; só avança com `date_last_updated` maior |
| Baixa de estoque por venda do ML (Etapa 2) | `(channel_id, external_order_id, external_item_id, variation_id)` único em `marketplace_stock_effects` | um movimento só |
| Volta de estoque por cancelamento (Etapa 2) | a mesma chave + `kind='cancellation'` | um movimento só |
| Envio de quantidade (Etapa 2) | `(listing_variant_id, sequence)`; valor **absoluto** recalculado na hora de enviar | enviar 2× o mesmo número não muda nada |
| Mudança de preço (Etapa 3) | `price_change_id` | relê antes de reenviar |
| Registro no Financeiro | `channel_orders (channel_id, external_order_id)` — com a correção da chave do R-163 | ignorado |

### 5.6 Auditoria, permissões e painel de impacto

- Toda ação do painel nova entra no registro `ADMIN_ACTIONS`/`ACTION_IMPACT` (`config/admin-actions.ts`, teste que cobre
  ação nova) com o texto do que muda para o cliente, a operação e o dinheiro.
- Permissões: leitura e conexão continuam `integrations.write`; ligar estoque por anúncio exige também `inventory.write`;
  preço exige `products.write` + custo visível (`costs.read`) para mostrar a margem. **Reautenticação (stepUp)** em: conectar
  conta, ligar a sincronização de um anúncio, "zerar tudo no ML", mudar preço, pausar/reativar.
- Auditoria na mesma transação (`02-ARQUITETURA.md` §3, regra 8: "toda mutação relevante grava `audit_logs` dentro da mesma
  transação"), **sem token** e sem dado pessoal do comprador.

### 5.7 Dados pessoais do comprador (LGPD)

- Guardar só: id do comprador no ML (número), apelido, cidade/UF de entrega (para o Financeiro/frete). Nome, endereço
  completo e telefone **não** são copiados; quando o dono precisa, abre o pedido no ML (link).
- `channel_orders.buyer_snapshot` passa a ter lista fechada de campos (teste). A limpeza por prazo do LGPD (PR-L4) passa a
  cobrir o espelho de pedidos do ML.
- A política de privacidade ganha a frase "vendas feitas no Mercado Livre são registradas no nosso sistema para estoque e
  contabilidade" (texto revisado pelo dono; conferido no código — skill `infinity-secure-change` §2).
- Regras do ML sobre uso de dados do comprador: §4.

### 5.8 Dinheiro das vendas do ML no Financeiro (revisão independente, A-2)

O plano não movimenta dinheiro do ML, mas **registra** valores que o Financeiro soma em lucro e margem. Com o registro
automático (D-4 = sim), um valor errado deixa de passar pela conferência humana — o mesmo tipo de buraco do R-130/R-131 na loja.
Por isso, **antes do PR E1-c** (registro automático), valem estes campos, regras e fontes:

**Campos do espelho (`marketplace_orders` / `marketplace_order_items`), todos em centavos; `null` = desconhecido, nunca zero:**

| Campo | Fonte no ML | Situação da fonte |
|---|---|---|
| `items_gross_cents` (Σ `unit_price × quantity`) | `order_items` do pedido | confirmado (§4.4) |
| `sale_fee_cents` por item | `order_items[].sale_fee` | confirmado (§4.4) |
| `buyer_shipping_cents` (frete pago pelo **comprador**) | envio do pedido | campo exato **não verificado** — o adapter atual usa `shipping.cost`/`payments[0].shipping_cost`, que é do comprador |
| `seller_shipping_cents` (custo do frete para o **vendedor**: frete grátis subsidiado, Flex) | recurso de custos do envio (`/shipments/{id}` e afins, com `x-format-new`) | **não verificado** qual campo; até confirmar: `null` |
| `discounts` (jsonb: cupom/campanha/co-participação do ML) | `/orders/{id}/discounts` (citado pela página de pedidos, segundo a revisão) | **não verificado** nesta rodada |
| `refunded_cents` | pagamentos do pedido (`partially_refunded`, `refunded`) | **não verificado** qual campo; até confirmar: `null` quando o status indicar estorno |
| `settlement_status` (`unknown`/`matched`/`mismatch`) | relatórios de liquidação do ML | só se D-16 = sim |

**Regras:**

1. **Desconhecido ≠ zero.** `seller_shipping_cents`, `refunded_cents` ou `discounts` desconhecidos deixam o lucro daquela venda
   **"estimado"** (mesma marcação do pacote financeiro, `PACOTE_FINANCEIRO.md`), nunca R$ 0 silencioso.
2. O Financeiro só **registra** a venda (`channel_orders`) com status `paid` (§6.5); `confirmed` sem pagamento não é receita.
3. **Cancelamento depois de registrado** e **`partially_refunded`**: nunca apagam o registro. Gravam um **ajuste** visível
   (linha de ajuste ligada ao `channel_order`, com data, motivo e valor), e o lucro do período em que o ajuste aconteceu
   mostra o abatimento. Estorno com valor desconhecido ⇒ lucro "estimado" até a fonte confirmar.
   **Quem lê os ajustes** (rerrevisão, B-R1): hoje o Financeiro e a Visão Geral somam `channel_orders` bruto por `status`
   (`src/modules/analytics/analytics.service.ts`, `src/modules/insights/insights.service.ts` e os indicadores que dependem
   deles). O PR E1-c **altera essas consultas** para abater `channel_order_adjustments` no período em que ocorreram, com teste;
   sem isso a tabela existe e o lucro continua errado.
4. Tarifa: vale a `sale_fee` do pedido; se o ML depois cobrar diferente (campanha, co-participação), só a conciliação (D-16)
   corrige — até lá a tela diz "tarifa informada no pedido".
5. As telas (§6.2) mostram cada valor com a sua origem ("frete pago pelo vendedor: desconhecido" em vez de inventar número).
6. Todo o E1-c passa por `infinity-financial-review`; os testes reproduzem os casos: venda simples, frete grátis do vendedor
   desconhecido, cancelamento depois de pago, estorno parcial, cupom do ML, pedido com `pack_id`.

**Conciliação com o que o ML liquida:** fica **fora** do E1-c por padrão e vira decisão do dono (D-16): "quer conferir o
repasse do ML dentro da Infinity, ou continua conferindo no próprio ML?". Se sim, é um PR próprio, depois de confirmar na
documentação oficial os relatórios de faturamento/liquidação.

---

## 6. Etapa 1 — Ver anúncios e pedidos no painel (sem escrever no ML)

### 6.1 O que muda para o dono

- Clica uma vez em **Conectar com o Mercado Livre** e autoriza no site do ML. Pronto: não precisa mais colar token nem
  baixar planilha.
- Vê no painel **todos os anúncios** (com as variações), qual produto da loja cada um representa, preço, quantidade no ML,
  situação (ativo, pausado…) e se é Full.
- Vê as **vendas do ML chegando sozinhas** (em minutos), com situação (pago, cancelado, enviado) e o produto da loja.
- Decide se as vendas do ML entram **sozinhas** no Financeiro ou se continua confirmando como hoje (§14, D-4).
- **Nada muda no ML.** O estoque da loja também não muda nesta etapa.

### 6.2 Telas (rascunho em texto — prévia visual antes do "sim")

**Integrações › Mercado Livre** (tela existente, reorganizada)

```
┌ Mercado Livre ───────────────────────────────────────────────────────────┐
│ ● Conectado como INFINITYLED (MLB) · conferido há 3 min                  │
│ Avisos do ML: recebidos hoje 42 · último há 1 min · atrasados 0           │
│ Anúncios: 18 (2 sem produto da loja) · Vendas lidas: 9 hoje               │
│                                                                           │
│ [Ver anúncios]  [Ver vendas do ML]  [Desconectar]                         │
│                                                                           │
│ Estoque único (Etapa 2): DESLIGADO   ·   Preço pelo painel (Etapa 3): DESLIGADO │
└───────────────────────────────────────────────────────────────────────────┘
Estados possíveis: "Não configurado (falta a chave do app no servidor)" · "Não conectado [Conectar com o Mercado Livre]" ·
"Conta errada (esperada INFINITYLED)" · "Reconectar: a autorização venceu ou foi revogada [Conectar de novo]" ·
"ML fora do ar / limite de consultas — tentando de novo às 14:32".
```

**Anúncios do Mercado Livre** (nova; tabela no computador, cartões no celular — padrão L3)

```
Filtros: [Todos ▾] [Sem produto da loja] [Com divergência] [Full] [Pausados]   Busca: [_______]

MLB123… · 100 Un Pixel/Lâmpada P3.9                       Ativo · Mercado Envios
  Produto da loja: PIX-P39-OUT · oferta 100 un  [trocar]
  Preço no ML: R$ 49,75 (promo R$ 48,26) · Preço no site: R$ 52,00
  Quantidade no ML: 65 · Disponível na loja: 4.300 un = 43 pacotes
  ⚠ No ML há mais pacotes do que a loja tem? Não.         [abrir no ML ↗]

MLB456… · Receiving Card Novastar (2 variações)            Ativo · Full
  ├ DH7508 → RCV-DH7508 · Full: 12 no armazém do ML (não conta no estoque da loja)
  └ DH7512 → (sem produto)  [vincular]
```

"Vincular" reaproveita o vínculo por identificador externo (`product_aliases`, ação `alias.change`) e grava o vínculo no
anúncio/variação; nunca cria produto nem muda preço.

**Vendas do Mercado Livre** (nova)

```
Período [Últimos 7 dias ▾]  Situação [Todas ▾]

#2000014931446481 · 30/10 14:02 · Pago · Mercado Envios (a enviar)
  1 × Kit 1.000 Un Pixel P3.9 Outdoor → PIX-P39-OUT × 1.000 un · R$ 338,87
  Tarifa informada no pedido R$ 54,22 · Frete pago pelo vendedor: desconhecido (lucro estimado) — §5.8
  No Financeiro: ✔ registrado (pago)      [abrir no ML ↗]
⚠ #2000… · item sem produto da loja: "CI/IC Circuito Integrado" [vincular]
```

### 6.3 Modelo de dados (migrations da Etapa 1)

Timestamp: a partir de `20261101` e sempre **depois** da última da `main` e de todo PR aberto no dia (START_HERE §10). Nome
provisório: `20261101090000_ml_read_mirror`. Tudo **aditivo**.

| Tabela / coluna | Para quê |
|---|---|
| `ml_oauth_states (state PK, code_verifier_encrypted bytea, user_id, admin_session_id, created_at, expires_at, used_at)` | `state` e PKCE de uso único |
| `marketplace_listing_variants (id, listing_id FK, external_variation_id null, variation_key text NOT NULL, user_product_id null, seller_sku null, seller_custom_field null, sku_mismatch bool, attributes_label, external_price_cents, external_stock, external_stock_is_exact bool, logistic_type, stock_locations jsonb, product_id null, offer_id null, needs_review, last_synced_at, raw_min jsonb)` — único `(listing_id, variation_key)` (`variation_key` = id da variação ou `''`; coluna própria porque o Prisma não expressa índice único por expressão) | variação (ou a "variação única" do anúncio sem variações). É a unidade de vínculo e, na Etapa 2, de estoque. `stock_locations` guarda as locations lidas (`meli_facility`, `selling_address`, `seller_warehouse` e quantidades) — um anúncio pode ter **Full e estoque local ao mesmo tempo** ("convivência Full e Flex"), então não cabe num booleano (M-1). `seller_sku` vem do atributo `SELLER_SKU`; `seller_custom_field` fica como **reserva**, com `sku_mismatch` quando os dois existem e diferem |
| `marketplace_listings`: `+ logistic_type`, `+ listing_type`, `+ user_product_id null`, `+ family_id null`, `+ has_variations bool` | dado externo do anúncio |
| `marketplace_orders (id, channel_id, external_order_id, pack_id null, status, status_detail null, shipping_id null, logistic_type null, buyer_ref jsonb (lista fechada), items_gross_cents, buyer_shipping_cents null, seller_shipping_cents null, refunded_cents null, discounts jsonb null, settlement_status, ordered_at, paid_at null, external_updated_at, last_fetched_at, channel_order_id null FK)` — único `(channel_id, external_order_id)` | **espelho** do pedido do ML (estado atual). Campos de dinheiro e `null` = desconhecido: §5.8. `channel_order_id` liga ao registro do Financeiro |
| `marketplace_order_items (id, marketplace_order_id FK, external_item_id, external_variation_id null, seller_sku null, title, quantity, unit_price_cents, sale_fee_cents, variant_id null FK, shipment_logistic_type null)` | itens do espelho; `shipment_logistic_type` decide a baixa na Etapa 2 (Full não baixa — §7.4) |
| `channel_order_adjustments (id, channel_order_id FK, kind [cancellation/partial_refund/fee_correction], amount_cents null, reason, occurred_at, source)` | ajuste visível no Financeiro sem apagar o registro (§5.8, regra 3) |
| `ml_rate_bucket (provider PK, tokens, refilled_at)` | balde de taxa compartilhado entre app e `worker-ml` (§5.4) |
| inbox: `webhook_inbox` + `next_attempt_at`, `attempts`, `status` | ticks sem `sleep` (§5.2) |
| `marketplace_sync_state (channel_id PK, orders_cursor timestamptz, last_missed_feeds_at, last_scan_at)` | cursores dos jobs |
| `webhook_inbox` (existe) com `provider='mercado_livre'` + coluna `status` (`received/ignored/processed/failed`) se ainda não houver | caixa de entrada |
| `channel_orders.imported_from` passa a gravar `api` quando vier da API (corrige a lacuna 8). O enum `ImportedFrom` **já tem** `spreadsheet` e `api` (`schema.prisma`): basta o service gravar o valor certo, sem migration | origem correta |

Rollback da migration: `docs/rollback/20261101090000_ml_read_mirror.down.sql` (padrão `<timestamp>_<nome>.down.sql` do
repositório; DROP das tabelas novas e das colunas novas, na ordem inversa; recusa se `marketplace_stock_effects` — Etapa 2 —
existir). Se algum PR acrescentar valor de enum, o `.down.sql` **não** o remove (o Postgres não remove valor de enum sem
recriar o tipo) e diz isso. Ensaiado num banco `_test` com log em `docs/evidence/ml-etapa1/`.

### 6.4 Porta e adapter

Em `src/modules/marketplace/ports/`:

```ts
// leitura (amplia a porta existente; nada de escrita aqui)
interface SalesChannelReader {
  id: string; isConfigured(): boolean;
  getAccount(): Promise<ChannelAccount>;
  listListingIds(cursor: ScanCursor): Promise<{ ids: string[]; next: ScanCursor | null }>;   // search_type=scan
  getListings(ids: string[]): Promise<ExternalListing[]>;        // até 20; inclui variações e logística
  getOrder(externalOrderId: string): Promise<ExternalOrder>;
  searchOrders(q: { updatedFrom: Date; offset: number }): Promise<Page<ExternalOrder>>;
  getMissedNotifications(): Promise<ExternalNotification[]>;
}
interface ChannelAuth {                                            // OAuth separado da leitura
  buildAuthorizeUrl(i: { state: string; codeChallenge: string }): string;
  exchangeCode(i: { code: string; codeVerifier: string }): Promise<ChannelTokens>;
  refresh(refreshToken: string): Promise<ChannelTokens>;
}
```

Em `src/integrations/marketplace/mercadolivre/`: `mercadolivre-channel.ts` (existe; amplia), `mercadolivre-auth.ts`,
`mercadolivre-http.ts` (timeout, balde de taxa, mapeamento de erros — já existe dentro do channel; extrair), `fixture/`
(adapter de **teste**, recusado em produção como os outros `*_MODE=fixture`). `ExternalListing` ganha `variations[]`,
`logisticType`, `isFulfillment`, `userProductId`.

### 6.5 Idempotência e ordem

- Pedido: o espelho só é sobrescrito quando o `date_last_updated` do ML é **maior** que o gravado (notificação velha
  chegando depois não volta o pedido de "cancelado" para "pago").
- Registro no Financeiro (se D-4 = sim): cria `channel_orders` uma vez por pedido **pago**, na mesma transação que liga
  `marketplace_orders.channel_order_id`. Pedido cancelado depois de registrado: **não apaga**; marca e mostra no Financeiro
  como cancelado (mesmo critério de hoje para a planilha — confirmar na implementação com o `finance.service`).

### 6.6 Conciliação e divergências (Etapa 1)

Só **mostrar**, nunca corrigir sozinho:

| Divergência | Onde aparece |
|---|---|
| Anúncio/variação sem produto da loja | filtro "Sem produto da loja" + contagem na Integrações |
| SKU do ML diferente do vínculo (ex.: P2.9 com SKU `P3.9`, `01-ANALISE-DADOS.md` §2.3) | selo "código divergente" |
| Venda com item sem produto | "Vendas do ML" com aviso; Financeiro com custo "desconhecido" (nunca zero) |
| Notificações atrasadas (> 30 min sem nenhuma e com venda achada pelo `poll`) | aviso na Integrações |
| Quantidade no ML maior que o disponível na loja (informativo nesta etapa) | selo amarelo no anúncio |

### 6.7 Interruptores (Etapa 1)

- `ML_CLIENT_ID`/`ML_CLIENT_SECRET` ausentes ⇒ "não configurado" (já é assim).
- `config/channels.ts` `mercadoLivre.notificationsEnabled: false` (novo): sem ele, a rota de webhook responde 200 e descarta;
  o `poll` continua.
- `mercadoLivre.autoRegisterSales: false` (novo; D-4): sem ele, venda do ML continua como prévia para confirmar.

### 6.8 Plano de testes (Etapa 1)

- **Antes de corrigir** (falham no código atual): duas renovações simultâneas com refresh de uso único derrubam a conexão
  (R-158); conta diferente da esperada é aceita (R-159); anúncio com variações vira um item só.
- Worker (A-1): ML lento/fora do ar (adapter `fixture` que demora ou responde 429) **não atrasa** `expire-reservations` nem
  os demais jobs da loja; nenhum tick do `worker-ml` passa do teto de tempo; 429 grava `next_attempt_at` e o tick seguinte
  pula o item; dois `worker-ml` (deploy sobreposto) nunca processam a mesma linha.
- Balde (M-4): app e `worker-ml` juntos não passam do teto por minuto.
- OAuth: `state` repetido, vencido, de outro usuário, ausente; `code` já usado; PKCE errado; callback com `error=access_denied`;
  conta de outro site (`MLA`); conta de teste em produção.
- Webhook: corpo grande, JSON inválido, `resource` com caminho estranho (`/orders/../users`), `user_id` de outra conta,
  `application_id` de outro app, a mesma notificação 50×, notificações fora de ordem (cancelado antes de pago), ML fora
  do ar no job (fica na fila, sem perder), 429 com `Retry-After`.
- Leitura: paginação > 1.000 anúncios (`scan`, `scroll_id` que vence em 5 min), `/items/bulk` com item que falha
  (`status_code` ≠ 200 no lote), SKU lido de `SELLER_SKU` (e não de `seller_custom_field`), anúncio Full, anúncio pausado/
  fechado, vendedor UP × modelo antigo, pedido com `pack_id` (carrinho com 2 pedidos), pedido sem SKU, resposta 206 parcial,
  pedido cancelado que a busca não devolve (visto só pelo `GET /orders/{id}`).
- LGPD: `buyer_ref` só com os campos da lista; nenhum token ou dado do comprador em log/auditoria (teste que varre o log).
- E2E: telas novas com o adapter `fixture` (computador e celular, claro e escuro).

### 6.9 Rollback (Etapa 1)

1. Desligar: `notificationsEnabled=false` e parar os jobs `ml.*` (chave em `config/channels.ts`, deploy) — o ML continua
   intacto, porque nada foi escrito lá.
2. Desconectar a conta no painel e revogar o app no ML (§5.1).
3. Código: reverter o PR. Dados: as tabelas novas podem ficar (não são lidas pelo código antigo) ou sair pelo script de
   rollback. `channel_orders` registrados pela API **ficam** (são vendas reais), com `imported_from='api'`.

### 6.10 Riscos (Etapa 1)

R-158, R-159, R-160, R-161, R-163, R-166, R-171 e R-174 (§12).

---

## 7. Etapa 2 — Estoque único nos dois sentidos

### 7.0 O que entra no estoque único (decisão D-6, 31/10/2026)

O dono respondeu: *"eu compro direto do meu fornecedor, não tenho estoque físico"* para os anúncios com 9.999/10.000. Logo,
a loja tem **dois tipos de produto**, e a Etapa 2 trata cada um de um jeito:

| Tipo | Como saber no sistema (já existe) | Etapa 2 faz |
|---|---|---|
| **Estoque físico** (a peça está na prateleira) | `products.allow_backorder = false` e estoque contado em `inventory_movements` | estoque único nos dois sentidos (§7.1 em diante) |
| **Sob encomenda / revenda** (compra do fornecedor depois da venda) | `products.allow_backorder = true` ("Sob encomenda" na loja, `config/labels.ts`) + `lead_time_days` ("Prazo para despachar") | **não** sincroniza quantidade: o ML continua com a quantidade que o dono puser lá; a venda do ML **não** baixa estoque (não há peça para baixar) e entra só no Financeiro |

- A loja **já sabe vender sob encomenda**: o produto com "vender sem estoque" (`allowBackorder`) é aceito no checkout sem
  estoque e aparece como "Sob encomenda", com o prazo de despacho (`leadTimeDays`, ou o padrão
  `shipping.default_lead_time_days`). **Se** os produtos do dono no servidor estão marcados assim hoje, este documento não
  conferiu (é dado de produção) — pergunta D-12.
- **Ponto a conferir no site (fora deste plano, anterior a ele):** pela leitura do código, a reserva de produto sob encomenda
  passa (`trg_reservation_within_available` libera `allow_backorder`), mas a **baixa** no pagamento cria um movimento
  negativo (`allocateOrderStock`, modo `consume`, e `consume`) e o gatilho `trg_movement_no_negative` recusa qualquer físico
  negativo, **sem** olhar `allow_backorder`. Se for isso mesmo, um pedido sob encomenda pago no site sem peça na prateleira
  pode falhar na hora de confirmar o pagamento. **Não foi provado com teste** (este PR não roda código); fica como
  acompanhamento para a coordenação conferir com um teste no banco `_test` antes de o dono vender sob encomenda pelo site.
- Ligar o estoque único num anúncio cujo produto é sob encomenda é **recusado** pelo sistema, com o motivo "produto sob
  encomenda: a quantidade do ML fica com você". Se o produto mudar de tipo (passou a ter estoque físico), o dono desmarca
  "vender sem estoque" e conta o estoque antes de ligar.
- **Fornecedor sem a peça** (o risco real da revenda: vender nos dois canais algo que o fornecedor não tem mais). Aprovado
  pelo dono em 31/10 (D-13; a tela ainda passa pelo "sim" visual): botão **"Fornecedor sem a peça"** no produto, que numa ação só (com painel de impacto):
  1. **tira o produto da venda no site com um sinal próprio**, sem tocar em `allow_backorder` (rerrevisão, M-R1): coluna nova
     `products.supplier_unavailable_at timestamptz null`. A vitrine e o checkout leem "preenchida ⇒ Indisponível"; a §7.0 lê
     "preenchida ⇒ não ligar estoque único". `allow_backorder` é o **discriminador de tipo** (revenda × prateleira) e fica
     estável; o rótulo "Sob encomenda" e o `lead_time_days` voltam sozinhos quando o sinal é limpo;
  2. **zera a quantidade no ML** dos anúncios daquele produto — escrita, então só a partir da Etapa 2 (antes disso, o painel
     mostra a lista dos anúncios com o link para pausar à mão no ML). Mecânica (M-R2):
     - passa pela **mesma outbox** do estoque (`marketplace_stock_pushes`, `reason='supplier_out'`), com resposta perdida =
       `unknown` e releitura, como todo envio (§7.3);
     - **relê o anúncio imediatamente antes** de zerar e guarda **o valor relido** (não um número antigo) junto com
       `last_pushed_qty = 0`;
  3. **"Fornecedor voltou a ter"** limpa o sinal no site e, no ML, **relê de novo** antes de agir: só restaura o valor guardado
     se o ML **ainda estiver em 0 e o último envio nosso foi esse 0**. Qualquer diferença (o dono mudou no app do ML, houve
     venda antes de o zero valer, outra escrita) ⇒ **não restaura**: mostra os dois números e o dono escolhe qual vale. Voltar
     pede o código do 2FA.
  - **Exceção registrada (§7.7, R-168):** este é o **único** caminho de escrita no ML que não passa pelo interruptor por
    variação (`stock_sync_enabled`), porque o produto sob encomenda nunca está no estoque único. Ele exige o interruptor do
    servidor (`config/channels.ts`) **e** o do canal (`sales_channels.sync_stock_enabled`), mais a ação com 2FA e painel de
    impacto; o modo ensaio não se aplica (a ação mostra a prévia antes de confirmar). É também o único caminho em que a
    Infinity **aumenta** a quantidade de um anúncio que ela não acompanha — por isso a releitura dupla e a recusa na dúvida.
- **Até a D-15 ser conferida** (rerrevisão, B-R3): um produto de revenda **sem** a marcação "Sob encomenda" seria tratado
  como "físico com 0". O E2-b não publica nada sem a confirmação do tipo na prévia, mas o **E2-a** (baixa por venda do ML)
  abriria um `oversold` e um aviso falso de "vendida duas vezes" para cada venda dele no ML — ruído, não dano (nada é
  cancelado nem cobrado). O E2-a só é ligado depois de a D-15 ser conferida com o dono.
- Prazo de manuseio no ML: o ML tem um campo de "disponibilidade/prazo de fabricação" por anúncio que **não foi conferido**
  na documentação oficial (§15). Até lá, o prazo do ML continua sendo posto pelo dono no próprio ML; a Etapa 3 pode passar a
  mandar o mesmo prazo do site, se o dono quiser (D-14).
- Venda sob encomenda que o fornecedor não consegue atender depois de vendida: continua sendo cancelamento **no canal onde
  foi vendida** (no ML, pelo painel do ML — pesa na reputação; no site, cancelar e devolver pelo painel do Mercado Pago, como
  hoje). A Infinity não cancela sozinha.

### 7.1 O que muda para o dono

- Você conta o estoque **só na Infinity** (entrada, saída, inventário — como hoje). O ML passa a mostrar a quantidade que a
  Infinity mandar, **anúncio por anúncio que você ligar**.
- Vendeu no ML ⇒ em minutos a peça sai do estoque da loja (e o site não vende mais aquela peça).
- Vendeu no site ⇒ em minutos a quantidade do ML baixa.
- Uma **folga de segurança** (ex.: 2 unidades) fica de fora do ML para cobrir os minutos em que os dois lados ainda não se
  falaram. Você escolhe a folga por produto.
- Se, mesmo assim, as duas vendas chegarem juntas para a última peça, a Infinity **não inventa estoque**: abre um aviso
  "vendida duas vezes" com o pedido do ML e o do site, para você decidir (enviar a peça a um, cancelar o outro **no ML**,
  repor). Ela nunca cancela pedido no ML sozinha.
- Os anúncios com **9.999 / 10.000** (revenda sob encomenda, D-6) **ficam de fora**: continuam com a quantidade que você
  puser no ML. Para eles vale o botão "Fornecedor sem a peça" (§7.0).
- **Full:** hoje você não usa (D-2). O desenho já prevê: a Infinity não mexe em quantidade de anúncio Full (o ML não deixa —
  §4.6); só mostra. Esse pedaço fica **fora dos primeiros PRs** e entra se você passar a usar Full.
- **Flex** (você entrega; D-3b): não muda nada no estoque — a venda Flex baixa como qualquer outra.
- Botão de emergência **"Parar e zerar no ML"**: põe 0 em todos os anúncios ligados (as pessoas não conseguem comprar no ML)
  e desliga a sincronização. Serve se algo parecer errado.

### 7.2 Telas (rascunho em texto)

**Anúncio do ML › Estoque** (painel do anúncio/variação)

```
Estoque único: ( ) Desligado  (•) Ligado   [modo ensaio: só mostrar o que faria ☐]
Produto: PIX-P39-OUT · este anúncio vende pacotes de 100 un
Disponível na loja: 4.300 un − folga 200 un = 4.100 un ⇒ envia 41 pacotes
Quantidade no ML agora: 41 · último envio 30/10 14:05 ✔ conferido
Outros anúncios do mesmo produto: 2 (Kit 1.000 → 4 pacotes; 500 un → 8 pacotes)
  ℹ Todos mostram o mesmo estoque; a folga cobre a corrida entre eles.  [ver]
[Salvar] (pede o código do 2FA)
```

**Estoque › Avisos do Mercado Livre** (novo filtro na tela de Atenção)

```
⚠ Vendida duas vezes · PCB-P39 · faltam 1 un
   ML #2000… (30/10 14:02, pago, a enviar)  ×  Site #1043 (30/10 14:01, pago)
   O que fazer: repor 1 un, OU enviar a um e cancelar o outro (o do ML se cancela no painel do ML).
   [Marquei como resolvido: repus o estoque] [… cancelei no ML] [… cancelei o do site]
⚠ Envio sem confirmação · MLB123 · enviado 41, o ML não respondeu · relendo às 14:09
⚠ Diferença · MLB456 mostra 9 no ML, a loja calcula 5 · ação: reenviar 5 [Reenviar] (ou esperar a próxima conferência)
```

**Integrações › Mercado Livre › Estoque único** (resumo + emergência)

```
Estoque único: LIGADO em 7 de 18 anúncios · fila: 0 · última conferência 03:00 ✔ sem diferença
[Parar e zerar no ML]  (pede o código; mostra a lista dos 7 anúncios antes de confirmar)
```

### 7.3 Como o número enviado é calculado (o coração da etapa)

Para cada variação ligada `v` (oferta com `pack_qty`, produto `p`):

```
disponível_p   = getStock(p).available        // fonte única; kit pelas peças (R-135); já desconta reservas do site
folga_p        = buffer configurado (padrão: config/channels.ts mercadoLivre.defaultSafetyBuffer, em unidades base)
publicável_p   = max(0, disponível_p − folga_p − pendente_ML_p)
quantidade_v   = floor(publicável_p / pack_qty_v)        (política `shared`)
               = min(cota_v, floor(publicável_p / pack_qty_v))  (política `fixed`: cota máxima por anúncio)
```

- **`pendente_ML_p`** (M-3), em unidades base do produto `p` (kit ⇒ peças):
  `Σ units_base` dos efeitos com `status in ('waiting_reservation','oversold')` **+** `Σ quantity × pack_qty` dos itens de
  pedidos do ML **conhecidos no espelho**, não cancelados e não enviados, cujo efeito **ainda não foi gravado** (pedido lido,
  efeito na fila). É o oráculo do teste de concorrência da §7.9.
- **Cota** (B-4): a coluna existente `stock_offset` (padrão 0) tem nome de deslocamento; o PR da Etapa 2 cria `stock_quota int
  null` (ou renomeia, se ninguém usa — hoje ninguém usa) e exige valor > 0 ao escolher `fixed`.
- **Limitação de `fixed` com User Products** (M-2): anúncios do **mesmo UP** recebem do ML a mesma quantidade por réplica, então
  cotas diferentes entre eles **não funcionam** (a réplica sobrescreve). `fixed` só vale entre anúncios de UPs diferentes; o
  painel recusa cotas diferentes no mesmo UP.

- Anúncio **só Full** (todas as locations `meli_facility`) ⇒ não envia. Anúncio em **convivência** (Full + local) ⇒ só a parte
  local é escrita, e só depois de o PR provar no teste de contrato que o `PUT /items` mexe apenas nela (hoje **não
  verificado** — §15); até lá, convivência também não envia. O dono não usa Full hoje (D-2).
- Anúncio com variação sem vínculo, produto **sob encomenda** (`allow_backorder = true`, §7.0), produto com
  estoque "desconhecido" (ex.: kit sem composição; kit com alguma peça sob encomenda) ⇒ **não envia** e mostra o motivo.
  Nunca envia número "de vitrine".
- **Várias variações/anúncios do mesmo produto** mostram cada um o total publicável (política `shared`, padrão do ML para
  vendedores pequenos). A corrida entre eles é coberta pela folga e pelo tratamento de "vendida duas vezes" (§7.6). Quem
  preferir zero risco usa `fixed` (cota por anúncio cuja soma ≤ publicável — o sistema recusa salvar cotas que somam mais).

Envio (`ml.stock.push`):

1. Um job por variação, **coalescido** (vários eventos seguidos geram um envio só; espera de 5–10 s).
2. **Antes de enviar**, processa as notificações de pedido pendentes daquele produto (para não "ressuscitar" uma unidade
   vendida no ML que ainda não foi lida — R-162).
3. Recalcula o número **na hora de enviar** (não na hora do evento) e envia o valor **absoluto**.
4. **Como escrever** (§4.6, §4.9):
   - **Brasil sem multiorigem (caso do dono, D-3b)**, vendedor no modelo **UP**: `PUT /items/{id}` com `available_quantity`
     em **um** anúncio do UP (não existe escrita por `/user-products/.../stock` para `selling_address` no Brasil — §4.6); o ML
     replica, de forma assíncrona, para os outros anúncios do mesmo UP, e a conferência **espera a réplica** em todos antes de
     dizer `confirmed` (M-2);
   - modelo antigo, anúncio **com variações**: relê o anúncio na hora e envia **todas** as variações (as ligadas com o número
     novo, as outras com o número que o ML já tem). Enviar só uma **apaga as outras** (R-172). Se a releitura falhar,
     não envia;
   - conta **multiorigem** (`seller_warehouse`): usa a API de estoque com `x-version` — escrita condicionada; 409 ⇒ relê
     pedidos e recalcula. **Sem multiorigem, no Brasil não há escrita com versão** (`selling_address` só é editável na
     Argentina e no Chile): a defesa contra a corrida é o passo 2 + a folga;
   - Full (`meli_facility`): nunca escreve.
5. Grava a tentativa (`marketplace_stock_pushes`) **antes** da chamada. Resposta: 200 ⇒ `sent`, relê o anúncio e marca
   `confirmed` se o número bater; timeout/5xx ⇒ `unknown` ⇒ **relê** o anúncio antes de qualquer reenvio; 4xx de regra (ex.: Full,
   anúncio fechado) ⇒ `rejected` com o motivo visível (sem laço). Em conta multiorigem, "200" no `PUT /items` **não prova**
   nada (o ML avisa que pode não atualizar): só a releitura confirma.
6. Quantidade 0 pausa o anúncio como "sem estoque" e voltar a > 0 **reativa sozinho** (§4.5). Anúncio que o dono pausou à
   mão (`paused_by_seller`) continua pausado — a Infinity não reativa anúncio na Etapa 2.

### 7.4 Venda no ML → estoque da Infinity

- Pedido do ML lido pela API (notificação ou `poll`) com item ligado ⇒ **na mesma transação**, sob `lockProductRows` das
  peças (R-135), grava um efeito único em `marketplace_stock_effects` e:
  - no **primeiro** status `confirmed` ou `paid` (D-7 = sim; a afirmação de que é aí que o próprio ML desconta o estoque
    veio da leitura do pesquisador e **não** foi reencontrada pela revisão — §4.10): cria a saída
    (`inventory_movements` tipo `sale`, `reference_type='marketplace_order_item'`) em unidades base (`quantity × pack_qty`;
    kit ⇒ peças). Status `invalid` ou cancelado antes de qualquer `confirmed/paid` não baixa nada;
  - tag `fraud_risk_detected`: a peça **continua segura** (baixada) e o pedido aparece com aviso "não enviar" até o ML
    cancelar — aí vale a regra de cancelamento abaixo;
  - **pedido `confirmed` sem pagamento** (boleto/Pix não pago — M-7): a peça fica segura (é a D-7), mas **com prazo**: depois de
    `mercadoLivre.unpaidHoldDays` (padrão proposto 3 dias; o dono decide na D-21) o efeito passa a `waiting_payment` e aparece
    na lista "peças presas por pedido do ML sem pagamento", com o botão **"Liberar a peça"** (2FA, painel de impacto, auditoria).
    Nada é liberado sozinho por tempo: liberar é decisão do dono (se o pedido for pago depois, o efeito volta a valer e, sem
    estoque, vira `oversold`). Se o ML cancelar, vale a regra de cancelamento abaixo;
  - pedido "não concretizado" (segundo o pesquisador, aparece cancelado no site do ML mas `confirmed` na API — **não
    reencontrado** pela revisão, §4.10): cai no caso anterior (prazo + "Liberar a peça"); a Infinity não devolve por suposição;
  - a conta é feita sobre o **disponível** (físico − reservas do site), não só sobre o físico. Atenção: o gatilho do banco
    (`trg_movement_no_negative`, migration `20260917180002`) só barra o **físico** negativo; ele **não** vê reservas. Por isso a
    primeira barreira é o serviço, sob a trava das linhas do produto;
  - **físico suficiente, mas a peça está reservada por um pedido do site ainda não pago**: grava o efeito como
    `waiting_reservation` (a peça fica segura para os dois). Se a reserva do site vencer ou for cancelada, o efeito do ML é
    aplicado sozinho (há prova: a reserva acabou). Se o cliente do site pagar, vira `oversold` (abaixo). Assim ninguém perde a
    peça por suposição;
  - **sem estoque suficiente** (o site levou a última peça): o sistema **não força**: grava o efeito como `oversold` com a
    quantidade que falta e abre o aviso "Vendida duas vezes" (§7.2). A peça que existe fica com quem pagou primeiro **na
    Infinity**; o dono decide o resto. Nenhum pedido é cancelado automaticamente em nenhum dos lados.
- **Cancelamento no ML** ⇒ só devolve ao estoque quando a **API** diz `cancelled` **e** o envio não saiu (sem `shipped`/
  `delivered` no `shipment`). Se já saiu, nada volta sozinho: vira devolução física, decidida pelo dono no fluxo de
  devolução que já existe (`ReturnItemDecision`). Movimento `cancellation` com a mesma chave (uma vez só).
- **Sob encomenda** (§7.0): venda do ML de produto com `allow_backorder = true` **não** mexe no estoque (efeito
  `skipped_backorder`); entra só no Financeiro e na lista "Vendas do ML" com o selo "comprar do fornecedor".
- **Full:** a decisão é **por item do pedido**, pelo tipo de envio (`shipment_logistic_type = fulfillment` ⇒ a peça saiu do
  armazém do ML ⇒ **não** baixa; entra só no Financeiro). Não se decide pelo anúncio, porque em convivência a mesma venda pode
  sair do Full ou do estoque local (M-1). Tipo de envio ainda desconhecido ⇒ baixa (lado seguro: segura a peça) e corrige com
  um movimento de volta quando o envio disser `fulfillment`.
  Mandar peças para o Full = saída manual do estoque da loja ("enviado ao Full"), registrada pelo dono.
- Mediação/devolução no ML: aparece na tela, mas estoque só volta pela decisão do dono (lado seguro: peça devolvida pode
  estar com defeito).

### 7.5 Modelo de dados (migrations da Etapa 2)

Nome provisório: `20261102090000_ml_stock_sync` (data real conforme START_HERE §10). Aditivo.

| Tabela / coluna | Para quê |
|---|---|
| `marketplace_listing_variants`: `+ stock_sync_enabled bool default false`, `+ stock_sync_dry_run bool default true`, `+ last_pushed_qty`, `+ last_pushed_at`, `+ last_confirmed_qty`, `+ last_confirmed_at`, `+ external_stock_version text null` | interruptor por variação (desligado e em ensaio por padrão) |
| `products`: `+ ml_safety_buffer int null` (null = padrão do `config`) — ou tabela `marketplace_stock_settings (product_id PK, safety_buffer)` para não tocar `products` (decidir na implementação) | folga por produto |
| `marketplace_stock_pushes (id, variant_id, desired_qty, computed_from jsonb, status [queued/sending/sent/confirmed/unknown/rejected], attempt, http_status, error_kind, created_at, sent_at, confirmed_at)` | outbox do envio |
| `marketplace_stock_effects (id, channel_id, external_order_id, external_item_id, external_variation_id, kind [sale/cancellation], units_base, status [applied/waiting_reservation/waiting_payment/oversold/skipped_full/skipped_backorder/skipped_unlinked], movement_id null FK, created_at)` — único `(channel_id, external_order_id, external_item_id, coalesce(external_variation_id,''), kind)` | idempotência da baixa e da volta |
| `marketplace_exceptions (id, kind [oversold/push_unknown/divergence/unlinked_sale], status open/resolved, detail jsonb, opened_at, resolved_at, resolved_by, resolution)` — índice único parcial por `(kind, chave)` aberto | avisos visíveis; resolução só com ação registrada (como `payment_exceptions`) |
| Gatilho de não-negativo (existe) | segunda barreira; a primeira é o serviço sob trava |

Rollback: `docs/rollback/20261102090000_ml_stock_sync.down.sql`, **ensaiado** em `_test` (estoque) com log em
`docs/evidence/ml-etapa2/`. O script **recusa** apagar `marketplace_stock_effects` com `movement_id` preenchido (os
movimentos são vendas reais e ficam; ver §7.10).

### 7.6 Conciliação e quando ML e site divergem

- **Conferência diária** (`ml.listings.scan`) e após cada envio: compara `quantidade_v` calculada × quantidade no ML.
  - Diferença com o ML **acima** do calculado (risco de vender o que não tem) ⇒ reenvia o calculado na hora (se ligado) e
    registra; se repetir 3× no dia, abre aviso `divergence` e para de reenviar aquele anúncio (alguém pode estar mudando à
    mão no ML).
  - Diferença com o ML **abaixo** do calculado (venda perdida, não risco) ⇒ só reenvia na próxima mudança; mostra.
- **Pedido do ML que o sistema não conhecia** (achado pelo `poll`/`missed_feeds`) ⇒ processa normalmente (efeito idempotente).
- **Alguém mudou a quantidade direto no ML** (app do ML): a Infinity **ganha** na próxima mudança/conferência — o painel
  avisa "a quantidade deste anúncio é controlada pela Infinity" (§14, D-8).
- **Inventário (contagem) na Infinity** ⇒ recalcula e envia como qualquer mudança.
- Regra geral: **o lado que reduz vence na dúvida.** Nada aumenta a quantidade no ML com informação incompleta (pedido do
  produto ainda na fila, envio anterior `unknown`, ML fora do ar).

### 7.7 Interruptores (Etapa 2)

1. Servidor: `config/channels.ts` `mercadoLivre.syncStockEnabled` (existe, `false`) **e** `sales_channels.sync_stock_enabled`
   (existe, `false`) — os dois precisam estar ligados.
2. Por variação: `stock_sync_enabled=false` e `stock_sync_dry_run=true` por padrão. Ligar pede 2FA e mostra a prévia
   ("o ML passará de 9.999 para 41").
3. **Exceção — "Fornecedor sem a peça"** (§7.0): escreve no ML (zera e, com releitura dupla, pode restaurar) sem o
   interruptor por variação, porque o produto sob encomenda nunca entra no estoque único. Exige os níveis 1 (código) e o do
   canal, 2FA e painel de impacto; sem modo ensaio. Registrado também no R-168.
4. "Parar e zerar no ML" (emergência) e "Parar sem zerar" (só desliga; o ML fica com o último número — avisado em vermelho
   que o ML **continuará vendendo** esse número).

### 7.8 Cenários de falha (obrigatórios pelo CLAUDE.md)

| Cenário | Comportamento |
|---|---|
| Resposta perdida no envio de quantidade | `unknown` ⇒ relê o anúncio; reenvia o valor absoluto recalculado; nunca soma |
| Mesma notificação de pedido 2× / notificação + `poll` juntos | efeito único (índice) ⇒ um movimento |
| Clique duplo em "ligar" ou em "zerar" | ação idempotente por variação; segunda vira nada |
| Concorrência: última peça vendida no site e no ML no mesmo minuto | trava por produto; quem chega 2º vira `oversold` com aviso; estoque nunca negativo |
| Atraso: notificação chega 2 h depois | `poll` de 10 min já pegou; efeito idempotente |
| Notificação fora de ordem (cancelado antes de pago) | o estado vem da API na hora do processamento, não da notificação |
| ML fora do ar | fila espera; anúncios ficam com o último número (que já tinha folga); aviso no painel após 30 min; recomendação ao dono no aviso: se demorar, "Parar e zerar" quando o ML voltar |
| Token vencido/revogado | escrita para; estado "Reconectar"; alerta por e-mail; a loja continua vendendo normalmente |
| Acesso de outra pessoa (notificação forjada) | só faz o sistema reler recursos da própria conta (§5.3) |
| Venda de anúncio Full | não baixa estoque da loja |
| Pedido cancelado depois de enviado | estoque não volta sozinho |
| Kit vendido no ML | baixa as peças (R-135); kit sem composição ⇒ não envia quantidade e não baixa (aviso `unlinked_sale`) |
| Produto apagado/arquivado na loja com anúncio ligado | envia 0 e desliga o vínculo com aviso |

### 7.9 Plano de testes (Etapa 2)

- **Antes de corrigir** (falham hoje): venda do ML não baixa estoque da loja; duas vendas da última unidade (site + ML) ⇒
  hoje ambas "existem" sem aviso.
- Banco (`tests/db/`, concorrência real como no `r135-kit-reservation.test.ts`): checkout do site × efeito de venda do ML na
  mesma peça; dois efeitos do mesmo pedido em paralelo; envio coalescido com 10 eventos; envio `unknown` seguido de releitura;
  `x-version` em conflito; cancelamento antes e depois do envio; kit; pack 1.000; Full ignorado; folga maior que o disponível
  (envia 0); `fixed` com cotas que somam mais (recusa).
- Contrato do adapter com respostas gravadas (sem dado pessoal) para item com e sem variação, Full e erro de regra.
- Rollback ensaiado (script) com movimentos existentes (recusa apagar).
- Ensaio real controlado: um anúncio de teste (usuário de teste do ML — §4) ou um anúncio pouco vendido do dono em modo ensaio
  por 48 h, comparando o que **seria** enviado com o real, antes de ligar de verdade.

### 7.10 Rollback (Etapa 2)

1. **Parar:** "Parar e zerar no ML" (seguro: ninguém compra no ML o que pode não existir) **ou** "Parar sem zerar" (o ML fica
   com o último número, que já tinha a folga). Depois, o dono ajusta as quantidades à mão no ML.
2. Desligar `syncStockEnabled` (PR pequeno + deploy, ou o interruptor do canal no painel) — a fila para de enviar e a venda do
   ML volta a **não** mexer no estoque da loja (comportamento da Etapa 1). A partir daí os estoques voltam a ser **separados**
   e o dono precisa contar à parte — o painel mostra isso em vermelho. Efeitos `waiting_reservation` abertos no momento do
   desligamento viram aviso para o dono decidir (não são aplicados nem descartados sozinhos).
3. Movimentos já criados por vendas do ML **ficam** (são vendas que aconteceram). Se precisar desfazer um específico, usa o
   "estornar movimento" que já existe (`reverseMovement`, com nota), um a um, auditado.
4. Código: reverter o PR; migration: script de rollback (recusa enquanto houver efeitos com movimento — §7.5).

### 7.11 Riscos (Etapa 2)

R-162, R-164, R-165, R-167, R-168 e R-172 (§12).

---

## 8. Etapa 3 — Preço e anúncios pelo painel

### 8.1 O que muda para o dono

- Na tela do anúncio do ML você vê o preço do ML, o preço do site, a **tarifa estimada do ML** e o **lucro estimado**, e pode
  mudar o preço do ML ali. Antes de enviar, o painel mostra "de R$ 49,75 para R$ 52,00; lucro estimado R$ 9,10 por pacote" e
  pede o código do 2FA.
- Pausar e reativar anúncio do ML pelo painel.
- "Seguir o preço do site com +X %": **não por enquanto** (D-9, 31/10). O desenho abaixo fica registrado, mas o PR da Etapa
  3 traz só o preço manual.
- **Fora desta etapa:** criar anúncio novo e mudar título/descrição/fotos (categorias e atributos do ML são complexos; fica
  para uma Etapa 3b, se você quiser).

### 8.2 Telas (rascunho em texto)

**Anúncio do ML › Preço**

```
Preço no ML: R$ 49,75   (promoção do ML ativa: R$ 48,26 até 05/11)
Preço no site (100 un): R$ 52,00
Novo preço no ML: [ 52,00 ]
  Tarifa estimada do ML (≈16 %): R$ 8,32 · Custo: R$ 10,00 · Frete médio: R$ 0,00
  Lucro estimado: R$ 33,68 por pacote (64,8 %)
  ⚠ Há promoção ativa no ML: mudar o preço pode encerrá-la ou não valer — ver §4.
[Revisar e enviar] → painel de impacto → código do 2FA → enviado ✔ conferido no ML 14:07
Histórico: 30/10 R$ 49,75 → R$ 52,00 por Eduardo · [voltar ao preço anterior]
```

**Anúncio do ML › Situação**: `Ativo  [Pausar]` / `Pausado  [Reativar]` (com painel de impacto; reativar pede 2FA).

### 8.3 Fluxo e regras

- O preço desejado do ML fica em `channel_prices` do canal `mercado_livre` (a tabela já é por canal) e todo envio grava
  `price_history` (`reason='sync'`, já existe no enum) — **uma só fonte** de preço por canal.
- Trava de margem: recusa enviar preço abaixo de custo + tarifa estimada (+ margem mínima de `config/pricing.ts`) sem uma
  confirmação extra explícita ("vender com prejuízo"); produto sem custo ⇒ mostra "lucro desconhecido" e pede a confirmação.
- Envio pela fila (`ml.price.push`) com estado `queued → sent → confirmed | unknown | rejected`. `unknown` relê o preço do
  anúncio antes de reenviar. Preço só é "confirmado" quando a releitura de `GET /items/{id}/sale_price` bate (os campos de
  preço de `/items` serão descontinuados — §4.7).
- **Automatização de preços do ML** (§4.7): se o anúncio estiver com ela ligada, o ML responde `item.price.not_modifiable`
  (400) ou **200 ignorando o preço** (aviso `cause_id 502`). Os dois viram `rejected` com o texto "este anúncio está com a
  automatização de preços do Mercado Livre ligada; desligue no ML ou deixe o ML decidir" — nunca "confirmado". O envio manda
  **só** o preço (nada de juntar outros campos, para não esconder o aviso).
- Preço abaixo de uma oferta ativa **acaba com a promoção** no ML: o painel avisa antes. Modelo antigo de variações: o mesmo
  preço em todas (o ML recusa diferentes); modelo UP: preço por variação. Onde a API recusar, o motivo aparece e nada é forçado.
- A API nova de preço padrão (`POST /items/{id}/prices/standard`) "ainda não está disponível" (§4.7): o PR da Etapa 3 reconfere
  e, se já existir, usa a nova.
- "Seguir o preço do site" (se D-9 = sim): uma mudança de preço no site **não** sai sozinha para o ML sem passar pela mesma
  trava de margem; mudanças grandes (> 20 %) ficam esperando confirmação do dono.

### 8.4 Modelo de dados (migrations da Etapa 3)

Nome provisório: `20261103090000_ml_price_push`. Aditivo.

| Tabela / coluna | Para quê |
|---|---|
| `marketplace_price_changes (id, variant_id/listing_id, old_cents, new_cents, requested_by, reason [manual/follow_site/undo], status, http_status, error_kind, created_at, sent_at, confirmed_at)` | outbox e histórico do envio |
| `marketplace_listing_variants`: `+ price_sync_mode [off/manual/follow_site] default off`, `+ follow_site_markup_bp int null` | interruptor por anúncio. **`follow_site` é valor reservado:** o service e o painel **recusam** gravá-lo enquanto a D-9 for "não por enquanto" (rerrevisão, B-R3), com teste |
| `marketplace_status_changes (id, listing_id, from, to, requested_by, status, …)` | pausar/reativar |

Rollback: `docs/rollback/20261103090000_ml_price_push.down.sql`, ensaiado.

### 8.5 Porta de escrita (separada da leitura, de propósito)

```ts
// src/modules/marketplace/ports/sales-channel-writer.ts — só existe a partir da Etapa 2
interface SalesChannelStockWriter {
  readStock(ref: VariantRef): Promise<{ quantity: number; version: string | null; isFulfillment: boolean }>;
  setStock(ref: VariantRef, quantity: number, expectedVersion: string | null): Promise<WriteResult>;   // Etapa 2
}
interface SalesChannelListingWriter {                                                                 // Etapa 3
  setPrice(ref: VariantRef, priceCents: number): Promise<WriteResult>;
  setStatus(listingId: string, status: "active" | "paused"): Promise<WriteResult>;
}
type WriteResult = { kind: "ok" } | { kind: "unknown" } | { kind: "rejected"; reason: string } | { kind: "conflict" };
```

O service só constrói o writer quando os interruptores do servidor estão ligados; com eles desligados, **não existe** objeto
que escreva no ML (mesmo princípio da porta só de leitura de hoje).

### 8.6 Conciliação, divergências, interruptores, testes, rollback e riscos (Etapa 3)

- **Conciliação:** a varredura diária compara o preço do ML com o último confirmado; diferente (mudado no app do ML ou por
  promoção) ⇒ **não sobrescreve**: mostra "o preço do ML mudou fora da Infinity" e o dono escolhe "manter o do ML" (atualiza
  `channel_prices`) ou "reenviar o meu".
- **Interruptores:** `config/channels.ts` `syncPriceEnabled` (existe, `false`) + `sales_channels.sync_price_enabled` (existe,
  `false`) + `price_sync_mode='off'` por anúncio.
- **Cenários de falha:** resposta perdida (relê), clique duplo (uma mudança por anúncio em andamento; a 2ª espera), preço
  com vírgula/centavos errados (validação em centavos inteiros; mostra o valor final em reais antes), promoção ativa
  (motivo visível), ML fora (fila), token revogado (para e avisa), outra pessoa no painel (RBAC + 2FA + auditoria).
- **Testes:** antes/depois da trava de margem; `unknown` → releitura; conflito com promoção; `follow_site` com mudança
  grande esperando confirmação; auditoria e `price_history`; E2E das telas.
- **Rollback:** desligar os interruptores; "voltar ao preço anterior" usa o histórico (um envio novo, com 2FA); código e
  migration como nas outras etapas. Vendas feitas no ML com o preço novo **mantêm** o preço pago (não volta).
- **Riscos:** R-169, R-170 e R-173 (§12).

---

## 9. Análise de impacto (estoque e dinheiro)

| Área | Etapa 1 | Etapa 2 | Etapa 3 |
|---|---|---|---|
| Checkout do site | nenhum | o disponível do site passa a cair com vendas do ML (correto: estoque único) | nenhum |
| Reservas (`stock_reservations`) | nenhum | nenhuma mudança na regra; efeitos do ML usam a mesma trava por produto (R-135) | nenhum |
| `inventory_movements` | nenhum | **novos movimentos** `sale`/`cancellation` com referência ao pedido do ML | nenhum |
| Pagamentos/estornos da loja | nenhum | nenhum | nenhum |
| Dinheiro do ML | nenhum (só lê) | nenhum | **muda o preço de venda no ML** (receita futura) |
| Financeiro | vendas do ML entram (automático só com D-4) | idem | margem estimada mostrada |
| Dados pessoais | espelho mínimo do comprador | idem | idem |
| ML (externo) | nada escrito | quantidade dos anúncios ligados | preço e situação dos anúncios ligados |

Pior caso de cada etapa e a defesa:

- **Etapa 1:** token vaza ⇒ alguém **lê** os anúncios e pedidos da loja (o escopo do app pode ser só leitura nesta etapa —
  §13, passo 6). Defesa: segredo só no servidor, cifra, revogação no ML.
- **Etapa 2:** bug publica quantidade maior que a real ⇒ venda sem peça ⇒ cancelamento no ML (penaliza a reputação do
  vendedor). Defesas: folga, "o lado que reduz vence", ensaio de 48 h, ligar um anúncio por vez, "Parar e zerar".
  Bug publica **menos** ⇒ venda perdida (aceitável no lado seguro).
- **Etapa 3:** preço errado (ex.: R$ 5,20 em vez de R$ 52,00) ⇒ vendas com prejuízo até alguém ver. Defesas: trava de margem,
  prévia com o valor final, 2FA, conferência após o envio, histórico para voltar.

---

## 10. Ordem de implementação (PRs sugeridos)

1. **E1-a** OAuth (callback, `state`/PKCE, conta esperada, trava do refresh, remove "colar token") + `infinity-segredo` com os
   nomes do ML + guia do dono. *Revisão: reviewer + security.*
2. **E1-b** Espelho de anúncios com variações e de pedidos, webhook, jobs, telas de leitura. Como cria o serviço `worker-ml`,
   o mesmo PR atualiza o `docs/02-arquitetura/CORE_PLATFORM_MAP.md` (passam a existir **dois** workers) e o roteiro de
   deploy (serviço novo no `docker-compose.prod.yml`, smoke da imagem e do serviço — skill `infinity-secure-change` §3.1;
   rerrevisão, B-R3). *Revisão: reviewer + security +
   ux/visual (telas com "sim" do dono).*
3. **E1-c** (se D-4 = sim) registro automático no Financeiro + correção da chave de pedido (R-163). *Revisão:
   reviewer + financial.*
3b. **E2-0** "Fornecedor sem a peça" (D-13 = sim, 31/10): tira do site já na Etapa 1 pelo sinal próprio
   `products.supplier_unavailable_at` (migration aditiva, com `.down.sql`; nunca mexe em `allow_backorder` — M-R1), sem
   escrever no ML (mostra os links para pausar à mão), e passa a zerar no ML pela outbox, com a releitura dupla da §7.0
   (M-R2), quando a escrita da Etapa 2 existir. Toca a vitrine e o checkout (o produto passa a "Indisponível"), então tem
   teste antes/depois no checkout. *Revisão: reviewer + ux; tela com "sim" do
   dono.* A Etapa 2 (E2-a, E2-b) continua no plano: o dono tem peças na prateleira (D-12 = "tenho sim").
4. **E2-a** Baixa de estoque por venda do ML (efeitos, avisos, Full ignorado) **sem** escrever no ML (o estoque já fica único
   num sentido). *Revisão: reviewer + financial (Fable na final, por ser estoque).*
5. **E2-b** Envio de quantidade (writer, fila, ensaio, emergência). *Mesma revisão.*
6. **E3** Preço e situação. *Revisão: reviewer + financial + security.*

Cada PR: teste que falha antes, documento atualizado, rollback ensaiado, CI verde, revisão independente sem BLOQUEANTE/ALTA.

---

## 11. Plano de testes — visão geral

| Tipo | O que cobre |
|---|---|
| Unitário (Vitest, sem banco) | cálculo da quantidade (§7.3), mapeamento de respostas do ML, validação do webhook, PKCE/state |
| Banco `_test` | idempotência, concorrência site × ML, trava do refresh, rollback dos scripts |
| Contrato | respostas gravadas e **sem dado pessoal** do ML (fixtures em `src/integrations/marketplace/mercadolivre/fixture/`) |
| E2E (Playwright, adapter `fixture`) | telas novas, celular e computador, claro e escuro, painel de impacto e 2FA |
| Ensaio real | usuário de teste do ML e/ou modo ensaio em produção por 48 h antes de ligar a escrita |

Nenhum teste chama o ML real no CI (como hoje para MP/ME).

---

## 12. Riscos novos (R-158 a R-174, reservados pela coordenação em 31/10/2026)

| ID | Sev. sugerida | Risco | Etapa | Mitigação planejada |
|---|---|---|---|---|
| R-158 | MEDIUM | Renovação do token sem trava: com refresh de uso único, duas renovações simultâneas derrubam a conexão (código atual: `MercadoLivreChannel.accessToken`) | 1 | trava única por provedor, gravar antes de usar, estado "Reconectar" + alerta |
| R-159 | MEDIUM | Conta errada aceita na conexão (pessoal, de teste ou de outro site) — hoje qualquer token vale | 1 | `ML_EXPECTED_USER_ID` + `site_id='MLB'` |
| R-160 | MEDIUM | Notificação do ML sem assinatura: corpo forjado poderia induzir processamento | 1 | corpo nunca confiado; releitura pela API; conferência de `user_id`/`application_id`; formato de `resource` fechado; limite por IP |
| R-161 | LOW | Tokens colados à mão no formulário atual (vazamento por chat/print/histórico) | 1 | OAuth com callback; formulário removido |
| R-162 | HIGH | Envio absoluto de quantidade "ressuscita" unidade vendida no ML ainda não lida (corrida envio × venda) | 2 | drenar pedidos pendentes antes de enviar; `x-version` onde existir; folga; recálculo na hora do envio |
| R-163 | MEDIUM — **correção no #263, ainda não mesclada** | Mesma venda do ML entra 2× no Financeiro se o número da planilha antiga for o `pack_id` e a API usar o `order.id` (o sufixo `-A/-B` já é tratado por `baseOrderId()` nos dois caminhos) | 1 | mapear `pack_id`/`order.id` nos dois caminhos antes de ligar o registro automático; teste com venda já importada pela planilha |
| R-164 | HIGH | Venda dupla da última peça (site + ML na mesma janela) | 2 | trava por produto, efeito `oversold` visível, estoque nunca negativo, decisão humana; folga |
| R-165 | MEDIUM | Anúncio Full tratado como estoque da loja (baixa em dobro ou envio recusado em laço) | 2 | `stock_locations` por variação (Full e local podem conviver); baixa decidida pelo tipo de envio de cada item; Full puro nunca envia; convivência só escreve a parte local depois de provada (M-1) |
| R-166 | LOW | Dado pessoal do comprador do ML copiado além do necessário | 1 | lista fechada em `buyer_ref`, limpeza por prazo, política de privacidade |
| R-167 | MEDIUM | Desligar a sincronização deixa o ML vendendo com o último número enquanto os estoques voltam a ser separados | 2 | "Parar e zerar" como padrão sugerido; aviso vermelho; guia do dono |
| R-168 | MEDIUM | Produtos **sob encomenda** (revenda sem estoque físico, D-6 de 31/10): (a) se entrassem no estoque único, o ML iria a 0 e as vendas parariam; (b) fora dele, quando o fornecedor fica sem a peça, os dois canais continuam vendendo o que não existe | 2 | (a) o sistema recusa ligar estoque único em produto `allow_backorder`; (b) botão "Fornecedor sem a peça" (§7.0, D-13), com sinal próprio `supplier_unavailable_at` (não mexe no tipo do produto) e escrita no ML pela outbox; **limitação registrada:** é o único caminho que escreve no ML sem o interruptor por variação e o único que pode **aumentar** a quantidade de anúncio não acompanhado — só restaura se o ML ainda estiver no nosso 0, senão o dono escolhe (M-R2); até a D-15, o E2-a pode abrir `oversold` falso para revenda sem marcação; cancelamento continua decisão do dono |
| R-169 | HIGH | Preço errado enviado ao ML (vírgula, centavos, pacote × unidade) gera vendas com prejuízo | 3 | trava de margem, prévia em reais, 2FA, releitura, histórico para voltar |
| R-170 | MEDIUM | Preço do ML mudado fora da Infinity (app do ML, promoção) sobrescrito pela Infinity | 3 | conciliação mostra e pergunta; nunca sobrescreve sozinha |
| R-171 | MEDIUM | **Código atual** (`mercadolivre-channel.ts`): multiget `/items?ids=` descontinuado desde 25/10/2026 e SKU lido de `seller_custom_field` em vez do atributo `SELLER_SKU` — leitura pode falhar ou vincular anúncio ao produto errado (vale já hoje, se alguém conectar a conta antes da Etapa 1) | 1 (existente) | migrar para `/items/bulk` e `SELLER_SKU` no PR E1-b; até lá, não conectar a conta pela tela atual |
| R-172 | HIGH | No modelo antigo de variações, `PUT /items` com `variations[]` **apaga** as variações não enviadas: enviar só a variação ligada destrói as outras no ML | 2 | sempre reler e enviar todas (ou nenhuma); preferir a escrita por UP; teste de contrato com anúncio de 3 variações |
| R-173 | MEDIUM | Com a automatização de preços do ML ligada, o `PUT` pode responder **200 e ignorar o preço**: tratado como sucesso, o painel diria "preço mudado" sem ter mudado | 3 | enviar só o preço; aviso `cause_id 502` e `item.price.not_modifiable` = `rejected`; confirmar só pela releitura de `sale_price` |
| R-174 | MEDIUM | O ML **desativa os tópicos** de notificação depois de falhas repetidas (servidor fora, senha da porta) e guarda as perdidas só 2 dias: vendas deixam de chegar em silêncio | 1 | `poll` de 10 min independente das notificações; aviso "avisos do ML parados"; guia para reativar; monitor externo do `/api/health` |

---

## 13. Guia do dono — criar o app de desenvolvedor no ML (rascunho, clique a clique)

> Faça só quando a coordenação avisar que a Etapa 1 está pronta para ligar. Os nomes dos botões podem mudar um pouco; se a
> tela estiver diferente, procure o nome parecido e anote o que viu.

**Regra de ouro:** a "Chave secreta" (Secret Key) do app **não vai para o chat**, nem para o Claude, nem para a coordenação,
nem por foto. Você copia no site do ML e cola **direto no servidor** com `infinity-segredo`.

### 13.1 Antes de começar
- [ ] Use a conta do ML **que vende** (a da loja), entrando como **administrador** — conta de colaborador/operador não
      consegue autorizar (§4.2).
- [ ] Ligue a **verificação em duas etapas** nessa conta do ML.
- [ ] O ML pede os **dados do titular validados** (no seu caso, o CNPJ do MEI e você como responsável). Se a tela pedir
      documento, faça antes.
- [ ] Atenção: **no Brasil o ML deixa criar só 1 aplicativo por conta.** Não crie um "de teste" com nome qualquer: crie
      direto o da loja, com os dados abaixo.

### 13.2 Criar o aplicativo (no computador)
1. Abra **https://developers.mercadolivre.com.br/devcenter/** e entre com a conta da loja.
2. Clique em **Criar uma aplicação** (ou "Criar aplicativo").
3. Preencha:
   - **Nome:** `Loja Infinity LED` (se disser que já existe, use `Infinity LED Loja`).
   - **Nome curto:** `infinityled`.
   - **Descrição** (até 150 letras; aparece quando você autorizar):
     `Liga a loja infinityled.com.br à minha conta: lê anúncios e vendas para estoque e financeiro.`
   - **Logo:** o arquivo do logo que a coordenação mandar.
   - **URL de redirecionamento:** `https://infinityled.com.br/api/integrations/mercadolivre/callback`
     (copie exatamente; a coordenação confirma o endereço antes, porque ele precisa existir no servidor).
   - **PKCE:** **ligado**.
4. **Escopos / permissões** — marque só o necessário para *ler*:
   - ☑ **Leitura** · ☑ **acesso offline** (pode aparecer como "offline_access" ou "atualizar token") · ☐ **Escrita: NÃO
     marque agora** (só na Etapa 2; aí você volta aqui, marca e reconecta).
   - Permissões funcionais: ☑ **Usuários** (já vem), ☑ **Publicação e sincronização**, ☑ **Vendas e envios**.
     Deixe desmarcadas: comunicações/mensagens, publicidade, métricas, ofertas/cupons, faturamento.
5. **Notificações:**
   - **URL de retorno de notificações:** `https://infinityled.com.br/api/webhooks/mercadolivre`
   - **Tópicos:** ☑ `orders_v2` (pedidos) · ☑ `items` (anúncios) · ☑ `shipments` (envios) · ☑ `user_products` (se aparecer) ·
     ☑ reclamações/`post_purchase` (se aparecer) · ☑ `fbm_stock_operations` **só se você usa Full**.
6. Clique em **Salvar / Criar**. A tela mostra o **App ID** (Client ID) e a **Secret Key**. **Não tire foto e não copie para
   o chat.**

### 13.3 Colar no servidor (PowerShell do seu PC)
1. O número do app:
   ```powershell
   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo ML_CLIENT_ID
   ```
   Cole o App ID. Quando perguntar "Reiniciar a loja agora?", responda **n**.
2. A chave secreta:
   ```powershell
   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo ML_CLIENT_SECRET
   ```
   Cole a Secret Key. Agora responda **s** para reiniciar.
3. Copie qualquer palavra comum (para tirar a chave da área de transferência). Se usa o histórico (**Windows + V**), apague
   o item da chave.

> Os comandos `ML_CLIENT_ID`, `ML_CLIENT_SECRET` e `ML_EXPECTED_USER_ID` existem no `infinity-segredo` a partir do PR E1-a
> (depois do merge e da atualização do servidor). Antes disso o comando recusa (de propósito). O `ML_CLIENT_ID` e o
> `ML_EXPECTED_USER_ID` só aceitam números: se aparecer "é só o número", você colou outra coisa — nada mudou.

### 13.4 Conectar a conta (no painel da loja)
0. **Antes de conectar (r228 B-4):** confirme com a coordenação que a **frase da política de privacidade** ("vendas feitas no Mercado Livre são registradas no nosso sistema para estoque e contabilidade") já está publicada e que a **limpeza por prazo** do espelho de pedidos está ligada: o "Ler agora" já grava o apelido do comprador assim que a conta é conectada.
1. Painel → **Integrações** → **Mercado Livre**. Digite o código do aplicativo autenticador (o mesmo do login do painel; se
   você entrou há menos de 5 minutos, pode deixar em branco) e clique em **Conectar com o Mercado Livre**.
2. Abre o site do ML: confira que está na **conta da loja** e clique em **Permitir**.
3. Volta ao painel com o aviso amarelo "**Conta conectada. Falta travar a conta da loja…**", a situação **Conectado**, a
   conta (apelido e "MLB") e a linha "Número da conta no Mercado Livre: 123456789". Se aparecer **"Conta errada"**, você
   estava logado em outra conta do ML: saia dela no site do ML e clique em Conectar de novo.
4. Trave a conta certa (para ninguém trocar por outra):
   ```powershell
   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo ML_EXPECTED_USER_ID
   ```
   Digite o **número da conta** que apareceu no passo 3 e responda **s**. Depois, a linha "Conta da loja travada no
   servidor" fica verde (**Sim, é esta conta**). Sem isso, ela fica amarela ("Ainda não") e a Etapa 2 não liga.
5. A tela diz "Conta pronta. A leitura dos anúncios e das vendas chega na próxima atualização": é isso mesmo — a leitura nova (com variações e o código certo,
   R-171) chega no PR E1-b. A coordenação avisa quando puder.

### 13.5 Se algo der errado
- **A chave secreta vazou** (foi para o chat, foto, lugar errado): no DevCenter, no seu app, **renove a Secret Key** (opção
  "na hora"), cole a nova com `infinity-segredo ML_CLIENT_SECRET` e clique em **Conectar** de novo no painel (renovar a chave
  derruba a conexão antiga — é o que se quer).
- **Desligar tudo:** painel → Integrações → **Desconectar**; depois, no site do ML, remova o acesso do app na área de
  segurança/aplicativos da sua conta (o nome exato do menu será conferido no dia); peça ao técnico, por escrito, para apagar as
  linhas `ML_*` do servidor.
- **"Reconectar"** no painel (e um e-mail de alerta): a autorização venceu ou foi revogada (troca de senha no ML, chave
  renovada, 4 meses sem uso). Clique em **Conectar de novo** — nada se perde.
- **"Avisos do ML parados"** no painel: no DevCenter, confira se os tópicos de notificação continuam marcados (o ML desliga
  quando o servidor falha muitas vezes) e marque de novo. As vendas não se perdem: a loja também consulta a cada 10 minutos.

---

## 14. Decisões do dono 31/10

### 14.1 Respostas (31/10/2026, no chat da Coordenação Infinity 6; texto do dono entre aspas)

| # | Pergunta (resumo) | Resposta do dono | O que muda no plano |
|---|---|---|---|
| D-1 | Usa Mercado Envios? | "sim" | o espelho lê o envio (`/shipments`, `x-format-new`) para mostrar "a enviar/enviado" |
| D-2 | Tem anúncio Full? | "por enquanto não tenho nada no full" | tratamento de Full fica desenhado mas **fora dos primeiros PRs** (§7.1) |
| D-3 | Conta do ML = CNPJ do MEI, e é administrador? | "CNPJ do MEI e eu sou o administrador" | o app é criado nessa conta (§13); a autorização funciona (exige administrador — §4.2) |
| D-3b | Usa Flex / multiorigem? | "uso flex mas vendo bem pouco" | Flex não muda o estoque; sem multiorigem ⇒ escrita de estoque por `PUT /items`/UP, sem `x-version` (§7.3) |
| D-3c | Automatização de preços do ML ligada? | "não" | a Etapa 3 pode mudar preço; a regra do R-173 continua (confere relendo) |
| D-4 | Vendas do ML entram sozinhas no Financeiro? | sim | `autoRegisterSales` entra na Etapa 1 (PR E1-c), **depois** de corrigir a chave do pedido (R-163) |
| D-5 | Importar todos os anúncios para vincular de uma vez? | sim | a Etapa 1 traz todos e sugere o vínculo; estoque continua ligado um a um |
| D-6 | Anúncios com 9.999 são sob encomenda? | "eu compro direto do meu fornecedor, não tenho estoque físico" | **Etapa 2 só para produto com estoque físico**; sob encomenda fica fora e ganha o "Fornecedor sem a peça" (§7.0) |
| D-7 | Segurar a peça quando o pedido aparece no ML? | sim | baixa no 1º `confirmed`/`paid` (§7.4) |
| D-8 | Quantidade mudada no app do ML não vale com estoque único? | sim | a Infinity corrige na conferência (§7.6) e avisa |
| D-9 | "Seguir o preço do site + X %"? | "não por enquanto" | `follow_site` sai do PR da Etapa 3 (fica só o preço manual pelo painel) |
| D-10 | Folga padrão de 2 unidades? | sim | `defaultSafetyBuffer` = 2 un (pixels: 200 un), ajustável por produto |
| D-11 | Começar a Etapa 2 com 1 anúncio em ensaio por 48 h? | sim | ensaio obrigatório antes de ligar a escrita (§7.9) |

### 14.2 Perguntas que o D-6 abriu

| # | Pergunta | Recomendação | Resposta do dono (31/10) e efeito |
|---|---|---|---|
| D-12 | Você tem **alguma** peça na prateleira hoje (estoque físico)? Se tem, quais? | Se "nenhuma", a Etapa 2 pode esperar | **"tenho sim"** (sem listar quais) ⇒ a **Etapa 2 continua valendo** para essas peças. Quais são fica definido produto a produto no painel: o que não estiver marcado "Sob encomenda" (com estoque contado) é estoque físico e pode ser ligado; a Etapa 1 mostra, na lista de anúncios, o tipo de cada produto para o dono conferir antes |
| D-13 | Quer o botão **"Fornecedor sem a peça"** (tira do site e zera no ML numa ação só, §7.0)? | **Sim** (protege a reputação no ML) | **"sim"** ⇒ entra no plano (PR E2-0, §10). A **tela** ainda passa pela prévia e pelo "sim" visual do dono |
| D-14 | Na Etapa 3, quer que o **prazo de despacho** do site também vá para o ML? | **Depois** — falta confirmar o campo na documentação do ML (§15) | sem resposta ainda |
| D-15 | No site, os produtos de revenda estão marcados como **"Sob encomenda"** com o prazo de despacho certo? | A coordenação confere com você no painel (é dado de produção; este documento não viu) | sem resposta ainda. **Importante para a Etapa 2:** é essa marcação que separa peça de prateleira de revenda (§7.0); um produto de revenda **sem** a marcação seria tratado como estoque físico (e o sistema publicaria a quantidade contada, provavelmente 0) — por isso o PR E2-b só liga um anúncio depois de o dono confirmar o tipo do produto na prévia |

### 14.2b Decisões que a revisão independente pediu (M-8, A-2) — em aberto

| # | Pergunta (para o dono, em linguagem simples) | Recomendação | Quando precisa |
|---|---|---|---|
| D-16 | Quer **conferir o repasse do ML** (quanto o ML pagou de verdade, com tarifas e descontos) **dentro da Infinity**, ou continua conferindo no próprio ML? | **Continua no ML** por enquanto; a Infinity mostra o que o pedido informa e marca "estimado" quando falta dado (§5.8) | antes do E1-c |
| D-17 | **Desde quando** a Infinity deve ler as vendas do ML? (o ML guarda 12 meses; as vendas antigas já vieram pela planilha) | **A partir do dia em que conectar** (ou do dia seguinte à última venda importada pela planilha), para não duplicar (R-163) | antes do E1-b |
| D-18 | Algum anúncio seu é de **catálogo** (aquele em que vários vendedores disputam a mesma página do produto)? | — (só informar; nesses o preço é disputado e muda a Etapa 3) | antes da Etapa 3 |
| D-19 | Depois da Etapa 1, a **importação por planilha** do ML fica como reserva ou sai do painel? | **Fica como reserva**, escondida num "avançado", para quando a conexão cair | antes do E1-b |
| D-20 | Os avisos "Reconectar o ML" e "avisos do ML parados" vão para **qual e-mail**? | O **e-mail da loja já cadastrado em Empresa** (o mesmo dos alertas de segurança) | antes do E1-a |
| D-21 | Na Etapa 2, pedido do ML **sem pagamento** prende a peça na loja **por quantos dias** antes de aparecer o botão "Liberar a peça"? (nada é liberado sozinho) | **3 dias** | antes do E2-a |

### 14.3 Perguntas originais (registro)

| # | Pergunta | Recomendação |
|---|---|---|
| D-1 | Você usa **Mercado Envios** (o ML gera a etiqueta) nos seus anúncios? | — (só informar) |
| D-2 | Algum anúncio seu é **Full** (as peças ficam no armazém do ML)? | — (só informar) |
| D-3 | A conta do ML que vende é **a mesma** do Mercado Pago da loja (CNPJ do MEI), e você entra nela como **administrador**? | — (só informar; o app deve ser criado na conta que vende) |
| D-3b | Você usa **Flex** (entrega você mesmo) ou tem **mais de um endereço de estoque** (multiorigem) no ML? | — (só informar; muda como o estoque é escrito — §7.3) |
| D-3c | Algum anúncio está com a **automatização de preços do ML** ligada (o ML ajusta o preço sozinho)? | — (só informar; nesses, a Etapa 3 não consegue mudar o preço — §8.3) |
| D-4 | As vendas do ML devem entrar **sozinhas** no Financeiro (sem você confirmar cada leitura)? | **Sim**, depois de corrigir a chave do pedido (R-163) |
| D-5 | Quer **importar todos os anúncios atuais** e vincular de uma vez (o sistema sugere, você confere), em vez de vincular um por um? | **Sim** para ver/vincular; o estoque continua ligado **um a um** |
| D-6 | Os anúncios com 9.999/10.000 de quantidade são de produto **sob encomenda** (você compra quando vende)? | Se sim, esses **não** entram no estoque único |
| D-7 | Na Etapa 2, a peça deve ficar **segura na loja já quando o pedido aparece no ML**, mesmo antes de o ML dizer "pago"? | **Sim** (lado seguro: evita vender a mesma peça no site) |
| D-8 | Você aceita que, com o estoque único ligado num anúncio, **mudar a quantidade no app do ML não vale** (a Infinity corrige)? | **Sim** |
| D-9 | Na Etapa 3, quer a opção "**seguir o preço do site + X %**" no ML? | **Não** no começo; preço do ML mudado à mão pelo painel |
| D-10 | Folga de segurança padrão de **2 unidades** por produto (pixels: 200 un)? | **Sim**, ajustável por produto |
| D-11 | Começar a Etapa 2 com **um único anúncio** pouco vendido, em modo ensaio por 48 h? | **Sim** |

---

## 15. O que não consegui confirmar

Procurado na documentação oficial em 31/10/2026 e **não** encontrado (ou ambíguo). Cada item é reconferido no PR da etapa
que depende dele.

1. **Números do limite de taxa** (por minuto/hora) e os cabeçalhos do 429 (`Retry-After`, `X-RateLimit-*`): não publicados.
   O plano começa conservador (60/min) e lê `Retry-After` se vier.
2. `limit` máximo e teto de `offset` em `/orders/search` (só há exemplo com 50; o teto de 10.000 citado é das reclamações).
3. Tamanho máximo do lote em `/items/bulk` e o que o `/items?ids=` antigo faz depois de 25/10/2026 (erro? continua?).
4. Se o ML **bloqueia** `access_token` na URL das chamadas comuns (a documentação só "recomenda" o cabeçalho; o adapter já usa
   cabeçalho).
5. Regras exatas de **mascaramento** do comprador em `/orders` (os exemplos mostram só `buyer.id`).
6. Número exato de retentativas da notificação ("8 tentativas em 1 hora" aparece em duas páginas que não batem 100 %).
7. O que `PUT /items` faz em anúncio **Full** sem multiorigem: recusa ou ignora? Só está confirmado que o local Full "não é
   editável pela API". O plano nunca escreve em Full, então tanto faz — mas o teste de contrato precisa da resposta real.
8. Lista completa e atual dos **tópicos** no DevCenter e se a escolha de permissão funcional separa leitura de escrita por
   área (o guia §13 pode precisar de ajuste no dia).
9. Se `POST /users/test_user` com `site_id=MLB` funciona hoje (o exemplo oficial usa `MLA`).
10. Prazo de retenção para dados de compradores (os termos dizem "enquanto necessário") e se algum escopo exige
    **certificação** do app (o ML "poderá" exigir).
11. O nome exato do menu, no site do ML, onde o vendedor **revoga** um aplicativo conectado.
12. Se a conta do dono já está no modelo **User Products** (`user_product_seller`) — se confere pela API quando a Etapa 1
    ligar; muda a forma de escrever estoque (§7.3).
13. Se os números da planilha antiga (`2000014931446481-B`) são `order.id` ou `pack_id` (R-163): só se confirma
    comparando com a API depois de conectar.

14. Campo oficial do ML para **prazo de disponibilidade / fabricação** do anúncio (para produto sob encomenda, D-6/D-14):
    não pesquisado nesta rodada.
15. Quais produtos do dono estão marcados como "Sob encomenda" no servidor (D-15) e se a baixa de pedido sob encomenda pago no
    site funciona sem peça na prateleira (§7.0, ponto a conferir): leitura de código, sem teste.
16. Se `available_quantity` lido com o token do próprio vendedor vem **exato** ou em faixa (`RANGO_*`) — M-6, §4.9 item 7.
17. Campos exatos do **frete pago pelo vendedor**, dos **descontos** (`/orders/{id}/discounts`) e do **valor estornado** — §5.8.
18. Se o `PUT /items` com quantidade, em anúncio de **convivência Full + local**, mexe só na parte local — M-1, §7.3.

Nenhuma fonte não oficial (blog, fórum) foi usada.

---

## 16. Autorrevisão (Opus, antes de entregar)

Feita pelo autor (Opus 5.5) com a cabeça das skills `infinity-reviewer`, `infinity-financial-review` e
`infinity-security-review`. **Não substitui** a revisão independente (CLAUDE.md, item 4), que fica para a coordenação.

O que a autorrevisão mudou no texto:

1. **Gatilho do banco não vê reservas.** O rascunho dizia que "o banco não deixa o estoque ficar negativo" como se isso
   bastasse. Conferido em `20260917180002_inventory_rules`: `trg_movement_no_negative` só barra o **físico** negativo. Uma
   venda do ML poderia levar uma peça reservada por um pedido do site ainda não pago. → §7.4 ganhou o estado
   `waiting_reservation` e a conta passou a ser sobre o disponível, sob a trava das peças.
2. **`x-version` não resolve no Brasil.** O rascunho apoiava a corrida "envio × venda" no `x-version`. A documentação
   oficial diz que o local `selling_address` só é editável na Argentina e no Chile → no Brasil, sem multiorigem, não há escrita
   condicionada. → §7.3 passou a depender de drenar os pedidos antes do envio + folga, e o R-162 ficou HIGH.
3. **PUT com variações apaga as outras** (fato oficial) → regra "todas ou nenhuma" e R-172.
4. **Preço ignorado com 200** (automatização de preços) → nunca confirmar sem reler `sale_price`; R-173.
5. **Cancelados somem da busca do vendedor** → o `poll` relê os pedidos abertos um a um; sem isso, uma volta de estoque
   por cancelamento nunca aconteceria (lado seguro, mas peça presa para sempre).
6. **Pedido "não concretizado" fica `confirmed` na API** → não devolve peça por isso (sem prova); aviso para o dono.
7. **Escopo de escrita só na Etapa 2** (menor poder enquanto só se lê) e **conta esperada obrigatória** para escrever.
8. Corrigida a frase sobre o servidor (§2): não afirmo o que não conferi.
9. **Depois das respostas do dono (31/10):** a D-6 mudou a premissa de que todo anúncio tem peça na prateleira. A Etapa 2
   passou a valer só para `allow_backorder = false` (regra já existente na loja, sem coluna nova); sob encomenda ganhou o
   "Fornecedor sem a peça"; o R-168 foi reescrito para esse caso; Full saiu dos primeiros PRs (D-2) e `follow_site` da
   Etapa 3 (D-9). Na leitura do caminho sob encomenda apareceu um possível problema **anterior** a este plano (baixa no
   pagamento × gatilho de físico negativo, §7.0), registrado como ponto a conferir, sem afirmar que é bug.

Conferido e mantido:

- Nenhum caminho cobra, estorna ou libera dinheiro; venda do ML nunca é cancelada pela Infinity (lado seguro: decisão humana).
- Resultado desconhecido (envio de quantidade ou de preço sem resposta) fica `unknown` e **relê** antes de agir; nunca vira
  "feito" nem "falhou" por tempo.
- Estoque nunca **aumenta** no ML com informação incompleta (§7.6 "o lado que reduz vence").
- Notificação forjada não grava nada: só provoca releitura de recurso da própria conta (§5.3).
- Segredos: chave do app só no `.env.production` via `infinity-segredo`; tokens da conta só cifrados no banco; nada em log,
  auditoria, chat ou repositório.
- Migrations todas aditivas, com data ≥ `20261101` conferida no dia contra a `main` e os PRs abertos, e rollback ensaiado
  em `_test` nas Etapas 2 e 3 (estoque e preço).
- Cenários exigidos pelo CLAUDE.md (resposta perdida, duplicidade, clique duplo, concorrência, atraso, provedor fora, acesso
  de outra pessoa): §7.8 e §8.6; os da Etapa 1 em §6.8.

Dúvidas que deixo para a revisão independente:

- A política `shared` (cada anúncio mostra o total publicável) com folga é suficiente para os pixels, que têm 3–4 anúncios
  do mesmo produto? A alternativa `fixed` (cotas) elimina a corrida entre anúncios, mas vende menos.
- Registrar venda do ML no Financeiro só quando `paid` (§6.5) e baixar estoque já no `confirmed` (§7.4) são momentos
  diferentes de propósito (dinheiro só com prova; peça segura cedo). Confirmar que não confunde o Financeiro.
- O tamanho da folga padrão (D-10) depende do volume de vendas, que ainda é pequeno; revisar depois de um mês.
- *Resposta da revisão independente à 1ª dúvida (M-2):* `fixed` **não funciona** entre anúncios do mesmo User Product (a
  réplica do ML iguala as quantidades); vale só entre UPs diferentes (§7.3).

---

## 17. Correções da revisão independente (`ae3105d3` → este commit)

Revisão: Fable 5.1, 31/10/2026, relatório `coordenacao/r182-revisao.md` (fora do repositório). Veredito **APROVADO COM
RESSALVAS** — 0 bloqueante, 2 altas, 8 médias, 9 baixas. As 4 afirmações da §2 sobre a Etapa 20 foram confirmadas no código.

| Achado | O que mudou | Onde |
|---|---|---|
| **A-1** worker sequencial; tabela `jobs` sem consumidor | processo próprio `worker-ml` (mesmo `runner`, outra lista); nenhum `sleep` no processo (espera = `next_attempt_at`); inbox/outbox varridas por tick com teto de tempo; coalescimento por índice único parcial; varredura em fatias por `offset`; alternativa (teto de 5 s no worker atual) registrada e não recomendada | §5.2 |
| **A-2** dinheiro do ML sem fonte nem regra | campos de dinheiro do espelho com `null` = desconhecido; lucro "estimado"; registro só com `paid`; ajustes visíveis (`channel_order_adjustments`) para cancelamento depois de pago e estorno parcial; conciliação com a liquidação vira D-16; tudo antes do E1-c, sob `infinity-financial-review` | §5.8, §6.2, §6.3 |
| M-1 Full × Flex (convivência) | `stock_locations` em vez de booleano; baixa decidida pelo tipo de envio de cada item; convivência só escreve a parte local depois de provada | §6.3, §7.3, §7.4, R-165 |
| M-2 "uma escrita por UP" | Brasil sem multiorigem: `PUT /items` em um anúncio do UP + esperar a réplica; `fixed` não vale no mesmo UP | §7.3 |
| M-3 `reservas_pendentes_ML` | definido como `pendente_ML_p` (efeitos `waiting_reservation`/`oversold` + itens conhecidos ainda sem efeito) | §7.3 |
| M-4 balde só no worker | balde no banco (`ml_rate_bucket`); painel lê o espelho e não chama o ML ao abrir página; `user_id` guardado (sem `/users/me` por página) | §5.4, §6.3 |
| M-5 teto do webhook sem IP | teto global por minuto, independente de `CLIENT_IP_SOURCE`; `signature_valid` sempre `false` para o ML e nunca usado como prova | §5.3 |
| M-6 `available_quantity` em faixa | marcado não verificado; teste de contrato com quantidade 7; `external_stock_is_exact`; sem número exato, compara só zero × não zero | §4.9, §6.3, §15 |
| M-7 peça presa sem prazo | `waiting_payment` depois de `unpaidHoldDays` (D-21) + botão "Liberar a peça"; nada liberado sozinho por tempo | §7.4, §7.5 |
| M-8 decisões que faltavam | D-16 a D-21 | §14.2b |
| B-1 | texto "eram R-PROVISÓRIO-1 a 17"; cabeçalho da §12; linha do `docs/README.md` | topo, §12, README |
| B-2 | rollback `.down.sql`; o enum `ImportedFrom` já tem `api` (sem migration) | §6.3, §7.5, §8.4 |
| B-3 | `variation_key` em vez de índice por expressão | §6.3 |
| B-4 | `stock_quota` em vez de reaproveitar `stock_offset` | §7.3 |
| B-5 | `SELLER_SKU` com reserva em `seller_custom_field` e selo de divergência | §2, §4.9, §6.3 |
| B-6 | R-163: o sufixo `-A/-B` já é tratado; a dúvida é `order.id` × `pack_id` | §2, §12 |
| B-7 | citação "§3.8" corrigida para "§3, regra 8"; `CORE_PLATFORM_MAP` citado como "item 4" | §5.4, §5.6 |
| B-8 | conferência cruzada confirmadas × só do pesquisador | §4.10, §5.3, §7.4 |
| B-9 | escopo é configuração do app, não do pedido de autorização | §4.9, §5.1 |
| extra (d) | prontidão `MERCADO_LIVRE` BLOCKED com escrita ligada e conta esperada ausente/diferente | §5.1 |

A ordem recomendada pela revisão vale: **antes do E1-b** A-1, M-4, M-5, M-6 (e D-17, D-19); **antes do E1-c** A-2 e D-16;
**antes do E2-a/E2-b** M-1, M-2, M-3, M-7 e D-21.

---

## 18. Correções da rerrevisão (`9d93f118`)

Rerrevisão: Fable 5.1, 31/10/2026, mesmo relatório (`coordenacao/r182-revisao.md`, seção "Rerrevisão em 9d93f118", fora do
repositório). Veredito **APROVADO COM RESSALVAS** — 0 bloqueante, 0 alta, 2 médias, 3 baixas. A-1, A-2 e as 8 médias da 1ª
rodada foram dadas como resolvidas; o plano entrou na `main` pelo PR #182.

| Achado | O que mudou | Onde |
|---|---|---|
| **M-R1** o botão mudava `allow_backorder`, que é o discriminador de tipo | sinal próprio `products.supplier_unavailable_at`; `allow_backorder` fica estável | §7.0 (passo 1), §10 (E2-0), R-168 |
| **M-R2** "voltar à quantidade guardada" aumentaria o ML com dado velho | zerar pela outbox relendo antes e guardando o valor relido; voltar relê de novo e só restaura se o ML ainda estiver no nosso 0, senão o dono escolhe; exceção ao interruptor por variação registrada | §7.0 (passos 2–3), §7.7 (item 3), R-168 |
| B-R1 ajustes sem consumidor | o E1-c altera `analytics.service.ts`/`insights.service.ts` para abater `channel_order_adjustments` no período | §5.8 (regra 3) |
| B-R2 balde segurando `FOR UPDATE` | consumo do token em transação curta com commit **antes** da chamada HTTP | §5.4 |
| B-R3 frases que faltavam | E1-b atualiza `CORE_PLATFORM_MAP.md` (2 workers) e o roteiro de deploy; `follow_site` recusado enquanto a D-9 for "não"; aviso de `oversold` falso até a D-15; limitação do M-R2 no R-168 | §10, §8.4, §7.0, R-168 |

**Acompanhamento fora deste plano** (já com a coordenação): pedido sob encomenda pago no site sem peça na prateleira pode
falhar na confirmação do pagamento (`allocateOrderStock` modo `consume` × `trg_movement_no_negative`, §7.0). A rerrevisão
confirmou a leitura do código; falta o teste no banco `_test`.

**Decisões ainda abertas:** D-14 e D-15 (§14.2) e D-16 a D-21 (§14.2b) — sem resposta do dono em 31/10/2026.

---

## 19. Implementação — PR E1-a "Conectar com o Mercado Livre" (Arquiteto 37, 12/11/2026, base `main` `6ca15ac8`)

> Escrito **antes** do código (CLAUDE.md, regra de segurança, item 3). O PR E1-a é o primeiro de três empilhados: **A** OAuth,
> tokens, trava da renovação, balde de taxa, prontidão e guia; **B** espelho de anúncios (variações, `/items/bulk`,
> `SELLER_SKU`) e de pedidos, telas "Anúncios do ML" e "Vendas do ML", `worker-ml`; **C** webhook, inbox e `missed_feeds`.
> Nada escreve no ML em nenhum dos três. Pedido do dono (12/11): "principalmente a integração com o mercado livre".

### 19.1 O que muda (PR A)

| Peça | Mudança |
|---|---|
| Tela Integrações › Mercado Livre | sai o formulário de **colar token** (R-161); entra **"Conectar com o Mercado Livre"** (2FA) com os estados da §6.2: não configurado · não conectado · conectado (conta, conferido há…) · conta esperada não definida · conta errada recusada · reconectar · ML fora/limite. A página **não chama o ML ao abrir** (§5.4): mostra o que o banco guardou |
| `GET /api/integrations/mercadolivre/callback` | volta do ML: exige a **mesma** sessão do painel que começou; confere o `state` (hash, uso único por `UPDATE … WHERE used_at IS NULL`, 10 min, mesmo usuário e sessão), troca o `code` com o `code_verifier` (PKCE S256), lê `/users/me` e só guarda se `site_id = MLB`, se a conta não for de teste (em produção) e se `user_id = ML_EXPECTED_USER_ID` (quando definido) |
| Tokens | cifrados (AES-256-GCM) em `integrations.config_encrypted`, nunca em log, auditoria, erro ou tela; conta (id, apelido, site) em coluna própria **sem segredo** (`integrations.account_info`) |
| Renovação | só sob `pg_advisory_xact_lock` por provedor, relendo o token dentro da trava (R-158): um processo renova, os outros usam o novo. `invalid_grant` ⇒ estado **"Reconectar"**, sem laço, sinal de operação `ml_reconnect_required` (o alerta por e-mail do R-23 já lê os sinais) |
| Balde de taxa | `ml_rate_bucket` no banco, uma linha por provedor, consumida num `UPDATE … RETURNING` de uma instrução só (commit antes do HTTP — B-R2); teto `channelsConfig.mercadoLivre.rateLimitPerMinute` = 60 |
| Adapter | `mercadolivre-http.ts` (tempo-limite, mapa de erros, balde), `mercadolivre-auth.ts` (porta `ChannelAuth`), `fixture/` (TESTE: recusado em produção; prontidão `TEST_ADAPTERS` acusa `ML_CHANNEL_MODE=fixture`); o leitor deixa de chamar `/users/me` a cada página (usa a conta guardada) |
| Configuração | `ML_EXPECTED_USER_ID` (só dígitos), `ML_CHANNEL_MODE` (`real`/`fixture`); `channelsConfig.mercadoLivre` ganha `notificationsEnabled: false`, `autoRegisterSales: false`, `rateLimitPerMinute: 60`, `oauthStateTtlMinutes: 10` |
| Servidor | `infinity-segredo` aceita `ML_CLIENT_ID`, `ML_CLIENT_SECRET` e `ML_EXPECTED_USER_ID` (este, só dígitos) |
| Prontidão | `MERCADO_LIVRE` continua READY (só leitura) e passa a dizer: não configurado / não conectado / conectado com conta esperada definida ou não |
| Migration | `20261112100000_ml_oauth` — **aditiva**: `ml_oauth_states`, `ml_rate_bucket`, `integrations.account_info`. Rollback `docs/rollback/20261112100000_ml_oauth.down.sql`, ensaiado em banco `_test` (`docs/evidence/ml-etapa1/`) |

### 19.2 Impacto

Checkout, pagamento, estorno, estoque, reserva e pedido da loja: **nenhum** (nenhum arquivo desses módulos muda). Dinheiro do ML:
nenhum (só lê). Acesso: novo caminho de **autorização de conta externa** pelo painel (2FA + `integrations.write`). Dados pessoais:
nenhum novo nesta parte (o apelido da conta da **loja** é dado da empresa). Jobs da loja: nenhum (o `worker-ml` é do PR B).

### 19.3 Cenários de falha (CLAUDE.md, item 2)

| Cenário | O que acontece |
|---|---|
| Resposta perdida na troca do `code` | o `state` já foi gasto; nada é guardado; a tela diz "não deu certo, clique em Conectar de novo". O `code` do ML é de uso único: repetir a volta não troca de novo |
| Clique duplo / duas abas em "Conectar" | cada clique cria um `state` próprio; só a volta com o `state` dela vale, uma vez. Duas voltas com o mesmo `state`: a 2ª é recusada (UPDATE de 1 linha) |
| Volta de outra pessoa / outra sessão (link do callback roubado) | recusada: o `state` está preso ao usuário **e** à sessão do painel; sem sessão, vai para o login e o `state` não é gasto |
| Conta errada (pessoal, de teste, de outro país) | não guarda; tela "conta errada"; auditoria `integration.connect_refused` com o motivo e o número da conta (sem token) |
| Concorrência na renovação (painel × worker) | trava única; um renova, o outro relê (teste R-158) |
| Resposta perdida na renovação | nada gravado; na próxima, o refresh antigo pode já não valer ⇒ "Reconectar" visível (nunca laço) |
| ML fora / 429 | erro tipado; balde no banco; a tela mostra o estado gravado; nada é dado como "conectado" por suposição |
| Sem `ML_CLIENT_ID`/`ML_CLIENT_SECRET` | "não configurado"; o botão não aparece; o callback responde 404 |
| Acesso de outra pessoa da equipe sem `integrations.write` | 403 na ação e no callback |

### 19.4 Rollback

1. Desligar: Desconectar no painel (apaga os tokens) e revogar o app no ML (§13.5). O ML continua intacto (nada foi escrito).
2. Código: reverter o PR; a tela volta a ser a antiga (que ninguém usou em produção — `infinity-segredo` não aceitava as chaves).
3. Dados: as tabelas novas podem ficar (o código antigo não as lê) ou sair com o `.down.sql` (ensaiado).

### 19.5 Testes e provas (PR A)

- **Antes** (`main` 6ca15ac8): `docs/evidence/ml-etapa1/before.log` — 2 renovações em vez de 1 (R-158), sem conta esperada (R-159),
  variações ignoradas (vai para o E1-b). O arquivo que rodou está guardado em `docs/evidence/ml-etapa1/antes.test.ts.txt`.
- **Depois:** `docs/evidence/ml-etapa1/after.log` — `tests/db/ml-oauth.test.ts` (16) + `tests/db/marketplace.test.ts` (13): state
  repetido (clique duplo), vencido, ausente, malformado, de outro usuário e de outra sessão; `code` usado/inventado; PKCE errado;
  `access_denied`; conta MLA; conta diferente da esperada; conta de teste em produção; conta esperada definida depois; sem permissão;
  sem chave; teto de "Conectar" abertos; desconectar; renovação concorrente (3 leitores, 1 renovação); renova antes de vencer;
  `invalid_grant` sem laço; balde compartilhado (30 pedidos, teto 10); ficha consumida antes do HTTP; varredura de log e auditoria
  sem token, code, state ou chave.
- **Rollback ensaiado:** `docs/evidence/ml-etapa1/rollback.log` (apaga, reaplica e recusa com a Etapa 2 presente).
- **Telas:** capturas 1440 e 390 (claro e escuro) com o adapter `fixture`, no portfólio da coordenação
  (`portfolio/2026-11-12-mercado-livre-etapa1/`): não conectado, conectado sem a conta travada, conectado, reconectar, conta errada.

### 19.6 Autorrevisão (Opus, skills `infinity-reviewer` + `infinity-security-review`, antes de entregar)

| # | Ponto | Conclusão |
|---|---|---|
| 1 | CSRF de login ("conectar a conta do atacante") | barrado: o `state` só vale na **mesma sessão do painel** que começou; o atacante não tem como gerar um `state` da sessão do dono |
| 2 | Link do callback vazado (histórico, print) | inútil: `state` de uso único, 10 min, preso à sessão; o `code` do ML também é de uso único e sem o `code_verifier` (cifrado no banco) não vale |
| 3 | Redirecionamento aberto | não há: a URL de autorização é montada no servidor com host fixo (`auth.mercadolivre.com.br`); a volta vai sempre para `/admin/integracoes?ml=<resultado de lista fechada>` |
| 4 | CSP `form-action 'self'` × ida ao site do ML | o painel roda com JS: a ação do servidor devolve o redirecionamento e o Next navega com `location` (não é envio de formulário), então a CSP não barra. Se alguém clicar **antes** de a página carregar o JS, o navegador pode recusar a ida — basta clicar de novo. Não afrouxei a CSP |
| 5 | Modo `fixture` | recusado em produção (vira "não configurado") e acusado na prontidão; no modo de teste a volta é na mesma origem, e o endereço do navegador fica no callback (recarregar mostra "este retorno não vale" — nada muda). Com o ML real a volta é navegação completa |
| 6 | Segredos | `client_secret` só no corpo do POST ao ML; tokens só cifrados; auditoria guarda número da conta e motivo, nunca token; teste varre log e auditoria |
| 7 | Conexão do pool durante a renovação | a transação da trava segura uma conexão pelo tempo do POST (até 8 s), só na renovação (a cada ~6 h) — aceitável; o balde usa instruções curtas fora dela |
| 8 | `invalid_grant` × outra renovação que acabou de acontecer | impossível confundir: a decisão de renovar é tomada **sob a trava**, relendo o token |
| 9 | Resíduos | (a) resposta perdida na própria renovação pode gastar o refresh ⇒ "Reconectar" (lado seguro, visível, com alerta); (b) leitura de anúncios ainda é a antiga (R-171) até o E1-b; (c) as rotas do ML não passam pela senha da porta da fase 0 só no webhook (E1-c) — o callback é aberto pelo navegador do dono, que já passou por ela |

### 19.7 Correções da revisão forte r227 (Opus, `c59ef602`: 0 bloqueante, 0 alta, 4 médias, 6 baixas)

| Achado | Correção | Teste |
|---|---|---|
| **M-1** a espera na trava contava nos 30 s da transação: com o ML lento, o refresh (uso único) podia ser gasto e o token novo perdido ⇒ "Reconectar" | a espera na trava tem teto próprio (`SET LOCAL lock_timeout`, 12 s) e a janela da transação subiu para 45 s; depois de pegar a trava, só chama o ML se ainda couber o HTTP (8 s) + 10 s para gravar. Passou do teto ⇒ `timeout` **sem chamar o ML** (o próximo relê) — `ML_REFRESH_TIMING` | `ml-oauth.test.ts` "r227": espera longa ⇒ 0 renovações e a conexão continua; sem janela ⇒ 0 renovações; espera curta + ML lento ⇒ 1 renovação gravada |
| **M-2** token sem `refresh_token` (app sem `offline_access`) deixava "Conectado" falso | a conexão é **recusada** (`no_offline_access`, tela: "o app do ML precisa da permissão offline_access"); conexão antiga sem refresh que venceu ⇒ `markReconnectRequired("no_refresh_token")` (Reconectar + alerta) | idem: recusa sem gravar; Reconectar + `ops.ml_reconnect_required` |
| **M-3** a varredura "nenhuma escrita no ML" só via `mercadolivre-http.ts`; `raw` era público | `MlHttp.raw` **privado** e só `GET` ou o `POST` exato de `/oauth/token`; o teste varre **toda** a pasta `src/integrations/marketplace/mercadolivre/` e quem usa o HTTP do ML (exatamente 1 POST, e só no HTTP) | `marketplace.test.ts` "nenhuma chamada de escrita" |
| **M-4** o PR tornava o R-171 alcançável ("Atualizar anúncios" logo depois de conectar) | interruptor `channelsConfig.mercadoLivre.legacyReadEnabled = false`: os botões "Atualizar anúncios" e "Buscar pedidos" **somem** (a tela diz "a leitura chega na próxima atualização") e o serviço **recusa**. O PR E1-b troca a leitura e religa | "M-4: o serviço recusa" |
| B-1 faltava provar o fixture recusado em produção | teste: em produção `mlFixtureMode()` falso, auth "não configurado", atalhos de teste lançam | "B-1" |
| B-2 o "antes" do R-159 era estrutural | registrado: o "depois" testa o comportamento (MLA, conta errada, conta de teste, conta trocada) | — |
| B-3 cifra que não decifra (chave trocada) aparecia "Conectado" | `decryptOrMark`: cifra presente que não decifra ⇒ "Reconectar" (`undecryptable`) | "B-3" |
| B-4 sem conta esperada, reconectar com OUTRA conta trocava em silêncio | recusa `different_account` (auditoria com `previousAccountId`); depois de Desconectar, pode trocar | "B-4" |
| B-5 prontidão comparava o valor cru do modo fixture | normaliza (trim + minúsculas) como o `config/env.ts` | — |
| B-6 skill `infinity-security-review` desatualizada | atualizada (OAuth + PKCE, `ml.connect` com 2FA, tokens que ninguém vê) | — |

Prova: `docs/evidence/ml-etapa1/after.log` (38 testes). Tela: só some o bloco de leitura antiga e aparece a frase "Conta pronta. A leitura…".

---

## 20. Implementação — PR E1-b "Ver anúncios e vendas no painel" (Arquiteto 37, 12/11/2026, empilhado sobre o E1-a)

### 20.1 O que muda

| Peça | Mudança |
|---|---|
| Leitura de anúncios | `/items/bulk` (lotes de 20, item com `status_code` ≠ 200 não derruba o lote), `SELLER_SKU` com reserva em `seller_custom_field` e selo "código divergente", **variações** (uma linha por variação em `marketplace_listing_variants`; anúncio sem variação = variação "única"), Full/Flex/Mercado Envios, User Products, varredura `offset` até 1.000 e `scan` + `scroll_id` acima (fecha o R-171 no código; o botão antigo também passou a `/items/bulk`) |
| Leitura de pedidos | por **data de atualização** desde o cursor − 15 min; releitura por `GET /orders/{id}` dos abertos (a busca esconde cancelados); espelho em `marketplace_orders`/`marketplace_order_items` com `pack_id`, item sem SKU, e **só avança** com `date_last_updated` maior (§6.5); resposta 206 = indisponível (nunca meia verdade) |
| LGPD (§5.7) | do comprador, só `{ id, nickname }` (`buyer_ref`); nome, documento, telefone, e-mail e endereço nem são lidos do JSON (teste) |
| Dinheiro (§5.8) | total dos itens e tarifa informada; frete do vendedor, estorno e descontos **desconhecidos = `null`** (a tela diz "desconhecido"). **Nada entra sozinho no Financeiro** (`autoRegisterSales = false`, D-4 → PR E1-c, que corrige antes o R-163) |
| Vínculo (D-5) | só por alias **resolvido** (o "Identificador externo" da aba Busca do produto); vínculo feito nunca é trocado por uma leitura; nunca cria produto, alias, estoque ou preço |
| Telas | **Anúncios do Mercado Livre** (`/admin/integracoes/mercado-livre/anuncios`: filtros Todos · Sem produto da loja · Com divergência · Full · Pausados, busca, variações com o produto da loja e o selo "Sob encomenda" — D-12) e **Vendas do Mercado Livre** (`…/vendas`: 7/30/90 dias, pagas, canceladas, com item sem produto; tarifa e frete com a origem). Cartões iguais no computador e no celular, sem hover. Integrações ganha "Ver anúncios", "Ver vendas do ML" e "Ler agora"; "Buscar pedidos → Importação" fica como **reserva** (D-19), escondida enquanto `legacyReadEnabled` estiver desligado (r227 M-4) |
| Worker (A-1) | `src/jobs/ml-runner.ts` (`pnpm jobs:ml`), serviço `worker-ml` no compose com **perfil `ml`** (não sobe com o `up` normal = desligado). Jobs `ml-token-refresh` (300 s), `ml-orders-poll` (600 s), `ml-listings-scan` (300 s); ticks com teto de 20 s; 429/5xx gravam `next_attempt_at` (sem `sleep`); trava por job (dois `worker-ml` nunca rodam o mesmo job). O `worker` da loja **não** tem nenhum job do ML (teste) |
| Migration | `20261112110000_ml_read_mirror` — **aditiva** (4 tabelas, 5 colunas). Rollback `docs/rollback/20261112110000_ml_read_mirror.down.sql`, **ensaiado** (`docs/evidence/ml-etapa1/rollback-b.log`): apaga só o espelho; anúncios antigos e vendas do Financeiro ficam |

### 20.2 Impacto

Checkout, pagamento, estorno, estoque, reserva, pedido da loja e Financeiro: **nenhum** (as tabelas novas são espelho; nenhuma leitura
delas existe nesses módulos). ML: só leitura. Dados pessoais: id e apelido do comprador do ML (lista fechada). Servidor: um serviço novo
no compose que **não sobe** sem `--profile ml`.

### 20.3 Cenários de falha

| Cenário | O que acontece |
|---|---|
| ML lento / fora do ar | o tick para no teto (20 s), não avança o cursor da página incompleta, grava a espera; o `worker` da loja nem percebe |
| 429 com `Retry-After` | espera gravada (até 15 min); o tick seguinte pula sem chamar o ML |
| Leitura velha chega depois (fora de ordem) | ignorada (`stale`): cancelado não volta a pago |
| A mesma leitura 50× / dois workers | uma linha só (trava por pedido + chave única); o job roda em um worker só |
| Cancelamento que a busca não mostra | aparece na releitura dos abertos |
| Pedido que o ML devolve inválido | pulado e mandado para o fim da fila; os outros seguem |
| Resposta parcial (206) | tratada como indisponível; nada gravado pela metade |
| Conta errada / sem conexão | o tick não chama o ML (`skipped`) |

### 20.4 Passo do servidor (depois do merge, com autorização escrita do dono ao Arquiteto 35)

1. Atualização normal (`infinity-atualizar`): aplica a migration; o `worker-ml` **não** sobe.
2. Depois que o dono conectar a conta (§13.4) e travar `ML_EXPECTED_USER_ID`: `infinity-compose --profile ml up -d worker-ml`.
   Conferir no log `ml.started` e, em até 10 min, `job.ok` de `ml-orders-poll`. Desligar: `infinity-compose stop worker-ml`.
3. Ainda **não** foi feito o smoke da imagem para o serviço novo (é a mesma imagem `tools` do `worker`, só outro comando): fica na lista
   do Arquiteto 35 antes de ligar (skill `infinity-secure-change` §3.1).

### 20.5 Provas

`docs/evidence/ml-etapa1/after-b.log` (`ml-read-mirror` 18, `ml-oauth` 25 com as correções da r227, `marketplace` 13, `compose-prod` 4), incluindo o
cenário de variações que falhava na `main` (`before.log`). Capturas 1440/390 (claro e escuro) com o adapter fixture no portfólio:
`depois-6-integracoes-leitura`, `depois-7-anuncios`, `depois-8-anuncios-sem-produto`, `depois-9-vendas`.

### 20.6 Autorrevisão (Opus)

| # | Ponto | Conclusão |
|---|---|---|
| 1 | Corpo do ML não confiável | tipos conferidos, ids por formato (`MLB\d+`, só dígitos), textos cortados, link do anúncio só do domínio do ML (sem `javascript:`/outro host na tela) |
| 2 | Dado pessoal | só id + apelido; teste com nome, e-mail, telefone e documento no JSON de entrada |
| 3 | Dinheiro | nada registrado no Financeiro; desconhecido = `null` e "desconhecido" na tela, nunca R$ 0,00 |
| 4 | Concorrência | trava por pedido (`hashtext`), chave única, releitura sob a trava; job com trava própria |
| 6 | **Pré-condição de privacidade (r228 B-4)** | o "Ler agora" já grava o apelido do comprador (R-166), então a frase da política de privacidade (§5.7, texto do dono) e a limpeza por prazo do espelho de pedidos (PR-L4) valem **antes de conectar a conta** — não só antes de ligar o `worker-ml`. Vai para o guia do dono (§13.4) e para o HANDOFF da coordenação |
| 5 | Resíduos | (a) as tarifas e o frete do vendedor dependem de campos ainda não verificados (§5.8) — por isso o E1-c só liga com `infinity-financial-review`; (b) o vínculo pela tela ("vincular" com 1 clique) ficou fora: hoje é pelo "Identificador externo" do produto; (c) avisos (webhook) e `missed_feeds` são o PR C desta etapa — até lá o `poll` de 10 min cobre (R-174) |

### 20.7 Correções da revisão forte r228-229 no PR B (Opus: 0 bloqueante, 0 alta, 4 médias, 9 baixas)

| Achado | Correção | Teste |
|---|---|---|
| **M-1** um pedido que sempre dava 404/403 travava a releitura de todos os abertos | 404 ganhou tipo próprio (`not_found`); na releitura, só falha do **canal** (limite, fora do ar, tempo, autorização) para o tick e grava a espera — problema de **um** pedido (404, 403, resposta inválida) manda só ele para o fim da fila (`rereadFailed`); a conexão não vira "erro" | `ml-read-mirror` "r228": 404 + 403 + 1 cancelado ⇒ o terceiro é relido e a conexão continua; `rate_limited` continua parando o tick |
| **M-2** o cursor de pedidos podia pular uma venda quando o tick parava no meio | uma busca que não terminou **continua** no próximo tick com o **mesmo** `from` e o offset salvo (`marketplace_sync_state.orders_from/orders_offset`, migration ainda aditiva); o cursor só vira base de uma busca nova quando a anterior chegou ao fim | duas páginas, teto de tempo corta depois da 1ª, a venda mais antiga da 2ª aparece no tick seguinte |
| **M-3** "total dos itens" parcial aparecia como valor conhecido | `mapOrder` devolve `itemsIncomplete`; com qualquer item sem preço/quantidade válidos, `items_gross_cents = null` e a tela mostra "desconhecido" | item sem `unit_price` ⇒ `null` |
| B-4 a pré-condição de LGPD valia só "antes de ligar o `worker-ml`", mas o "Ler agora" já grava o apelido | a frase da política e a limpeza por prazo valem **antes de conectar a conta** (§20.6 item 6; vai para o guia e o HANDOFF) | teste de documento |
| B-2, B-3, B-5, B-9 | ficam registradas como resíduo (a situação se corrige no tick seguinte; `paid` relido sem janela; teto de tempo não cobre o corpo; cosméticos) — nenhuma toca dinheiro, estoque ou acesso nesta etapa | — |

---

## 21. Implementação — PR C "Avisos do Mercado Livre" (Arquiteto 37, 12/11/2026, empilhado sobre o E1-b)

### 21.1 O que muda

| Peça | Mudança |
|---|---|
| Rota | `POST /api/webhooks/mercadolivre`: só **valida e grava** (nenhuma chamada ao ML); corpo ≤ 8 KB (413), JSON (400), tópicos `orders_v2` e `items` com `resource` de formato **fechado** (`^/orders/\d{1,20}$`, `^/items/MLB\d{1,15}$` — impede caminho arbitrário); tudo que é aviso bem formado responde **200** (inclusive ignorado/repetido/acima do teto), porque o ML desativa tópicos que falham (R-174) |
| Verificação (R-160) | `application_id` = `ML_CLIENT_ID` e `user_id` = conta conectada; diferente ⇒ gravado como `ignored`, nunca processado; `signature_valid = false` sempre e nunca usado como prova; grava só `{topic, resource, user_id, application_id, sent, attempts}` (sem cabeçalho, IP ou campo extra) |
| Limites (M-5) | 120/min por IP confiável **e** teto global de 300 avisos não processados por minuto (vale mesmo sem `CLIENT_IP_SOURCE`); acima, 200 e não grava — o `poll` cobre |
| Idempotência | `external_id = sha256(topic|resource|sent)`, único por provedor (`createMany … skipDuplicates`) |
| Processamento | job `ml-inbox` (15 s) no `worker-ml`: lote com `FOR UPDATE SKIP LOCKED` + "aluguel" de 2 min (dois workers nunca pegam a mesma linha); busca o recurso **pela API** e confere o dono (`seller.id`/`seller_id`); falha passageira ⇒ `next_attempt_at` (Retry-After ou exponencial até 15 min); 8 falhas ou resposta inválida ⇒ `failed` |
| Avisos perdidos | job `ml-missed-feeds` (1 h): `GET /missed_feeds?app_id=` pelo **mesmo** caminho de validação |
| Interruptor | `channelsConfig.mercadoLivre.notificationsEnabled = false` (padrão): a rota responde 200 e descarta; o `ml-missed-feeds` não roda. Ligar = PR revisado depois de o `05-proxy.sh` liberar o caminho na senha da porta da fase 0 (ainda **não** mexido — script de produção pede ensaio próprio) |
| Painel | Integrações mostra "Avisos automáticos do ML": desligados, ou recebidos em 24 h · último · atrasados (> 30 min sem processar) |
| Migration | `20261112120000_ml_inbox` — **aditiva** (3 colunas com padrão + 1 índice na `webhook_inbox`; o Mercado Pago não as lê — suítes do MP verdes). Rollback ensaiado (`rollback-c.log`) |

### 21.2 Impacto, falhas e rollback

Impacto: nenhum em checkout, pagamento, estoque, pedido ou Financeiro; a tabela `webhook_inbox` ganha colunas que o Mercado Pago ignora.
Falhas: aviso forjado no pior caso faz o sistema **reler** um recurso nosso pela API (nunca grava o corpo); enxurrada ⇒ tetos; ML fora ⇒
fila com espera; aviso perdido ⇒ `missed_feeds` (2 dias) e o `poll` de 10 min. Rollback: interruptor já desligado; reverter o PR; `.down.sql`.

### 21.3 Provas

`docs/evidence/ml-etapa1/after-c.log` — 95 testes (`ml-notifications` 10, `ml-read-mirror` 18, `ml-oauth` 25, `marketplace` 13,
`stage26a-webhook` 16 do Mercado Pago, para provar que a mesma tabela segue igual para ele).

### 21.4 Falta para fechar a Etapa 1 do plano

1. **E1-c do plano** (registro automático no Financeiro, D-4): antes, a correção da chave do pedido (R-163, `pack_id` × `order.id`) e
   `channel_order_adjustments` com as consultas do Financeiro (§5.8, B-R1); D-16 em aberto. Revisão `infinity-financial-review`.
2. `05-proxy.sh`: caminho do webhook fora da senha da porta (ensaio do script) — só quando for ligar os avisos.
3. Política de privacidade: frase do §5.7 (texto do dono) e limpeza por prazo do espelho de pedidos (PR-L4) antes de ligar o `worker-ml`.
4. "Vincular" com um clique na tela de Anúncios (hoje: "Identificador externo" na aba Busca do produto).

### 21.5 Correções da revisão forte r228-229 no PR C (M-4 e B-1)

| Achado | Correção | Teste |
|---|---|---|
| **M-4** avisos forjados (sem assinatura) esgotavam o balde de 60 chamadas/min e enchiam a caixa sem limite — **(c) fechou só em parte (rerrevisão r231 M-3):** a leitura das fichas não faz a recarga pelo tempo e a reserva é conferida só no começo do tick; **pré-condição antes de ligar `notificationsEnabled`** (ler com a mesma fórmula de recarga e limitar o lote a `fichas − 15`) | (a) **coalescer**: já existe aviso pendente do mesmo `topic+resource` ⇒ não grava outro (o `sent` variando não enche a fila); (b) 404, 403 e resposta inválida ⇒ `failed` **na 1ª tentativa** (não 8); (c) o `ml-inbox` **pula o tick** quando o balde tem menos de 15 fichas (o poll, a varredura e a renovação têm prioridade); (d) o teto global (300/min) conta **todas** as linhas do provedor, inclusive as ignoradas, e vira sinal de operação; (e) retenção: `ml-inbox-purge` (diário) apaga as linhas **resolvidas** do ML com mais de 14 dias (nunca as do Mercado Pago, nunca as pendentes); o painel não conta os ignorados nas "24 h" | `ml-notifications` "r228" (6 testes) |
| **B-1** a conferência do dono do recurso falhava aberta (sem `sellerId`, gravava) | **falha fechada**: sem `sellerId` conhecido ou diferente da conta conectada ⇒ `ignored` (`seller`/`seller_unknown`), nada gravado | "B-1" |
| B-6, B-7, B-8 | detalhes do `ml-inbox`, cobertura e documentação: o que era barato entrou (esta seção, testes); o resto fica como resíduo | — |

Resíduo declarado: o `ml-inbox` ainda pode gastar até 45 fichas/min dos 60 num ataque com ids corretos — por isso `notificationsEnabled` continua
**desligado** e só liga por PR revisado, depois do `05-proxy.sh` (§21.4).

---

## 22. PR D — e-mail ao dono "Nova venda no Mercado Livre" (Arquiteto 37, 13/11/2026, empilhado sobre o PR C)

Pedido do dono (12/11/2026, pela Coordenação 9): *"o mercado livre nao tem me avisado no momento que eu tenho uma venda, entao quero que
voce me envie notificação quando eu venda algo"*.

### 22.1 O que muda

| Peça | Mudança |
|---|---|
| Quando dispara | quando um pedido do ML passa a **pago** no espelho — pelo aviso (webhook → `ml-inbox`) ou pela leitura periódica (`ml-orders-poll`, "Ler agora"). Não depende do `autoRegisterSales` (o Financeiro continua sem nada automático) |
| Quantas vezes | **1 e-mail por venda**, enviado **~3 minutos depois** de o pedido entrar pago (r231 A-1: no ML cada produto do carrinho é um pedido próprio e o poll/os avisos os gravam um por vez; mandar na hora levava só o 1º pedido e um total parcial) — quem envia é o `retry-notifications`, com o carrinho já completo; o carrinho (`pack_id`) agrupa os pedidos **pagos**; chave única na fila de avisos (`notification_deliveries.event_key` = `owner.ml_sale:pack:<id>` ou `owner.ml_sale:order:<id>`) + o claim atômico da entrega = idempotente (aviso repetido, duas leituras, dois workers) |
| Sem e-mail em massa | venda paga **antes** da conexão da conta (1ª leitura) ou há **mais de 48 h** (achada tarde) não avisa; **teto** de `channelsConfig.mercadoLivre.saleNoticeMaxPerHour` = 20 e-mails por hora (acima, auditoria `ml.sale_notice.capped` e a venda fica na tela) |
| Conteúdo | itens, quantidade, valor informado pelo ML (**"desconhecido" se algum item veio sem preço** — assunto, total e um aviso "confira o valor no ML"; nunca soma parcial, r231 M-1), produto da loja ligado, tipo de envio (Mercado Envios / Flex / Full), "prazo de despacho: veja na venda no ML" (o prazo vem da API de envios, que a Etapa 1 ainda não lê), números das vendas no ML e o **apelido** do comprador — nada de nome, documento, telefone, e-mail, endereço nem o id dele (R-166) |
| Links | o botão leva à tela **Vendas do Mercado Livre** no painel, que agora tem "Abrir esta venda no Mercado Livre ↗" em cada venda (`https://www.mercadolivre.com.br/vendas/<nº>/detalhe` — endereço a reconferir no dia, §15). O layout dos e-mails só aceita links do próprio site (anti-phishing): o número da venda no ML vai em texto. **Não** afrouxei essa regra |
| Cancelamento | só se o aviso da venda **realmente saiu** (`status = sent`, r231 B-1); sai na hora e a chave é por **pedido** (`owner.ml_sale_cancelled:order:<nº>`, r231 M-2). Cancelou **um** pedido de um carrinho que ainda tem outros pagos ⇒ "Pedido cancelado … **os outros continuam valendo**" (lista os pedidos); cancelou o último ⇒ "Venda cancelada … não envie" |
| Destino | o e-mail de avisos da Empresa (`notifications.owner_email`, o mesmo do aviso de venda do site e dos alertas); sem ele, nada sai |
| Interruptor | `notifications.owner_ml_sales`, **ligado por padrão** (o dono pediu); botão "Desligar/Ligar avisos de venda" em Integrações › Mercado Livre (ação `ml.sale_notices`, `integrations.write`, auditoria `setting.updated`; não muda o destino do e-mail) |
| Infraestrutura reaproveitada | fila e entrega dos avisos ao dono (`owner-notices.ts` + `deliveries.service.ts`, com o job `retry-notifications`), layout único dos e-mails (#68) |
| Migration | nenhuma (a configuração nasce no 1º "Desligar"/"Ligar"; sem a linha, vale "ligado") |

### 22.1b Correções da rerrevisão r228-231 (Opus: 0 bloqueante, 1 alta, 3 médias, 6 baixas) no PR D

| Achado | Correção | Teste (`ml-sale-notice`, "r231", com remetente que CAPTURA o envio, não o console) |
|---|---|---|
| **A-1 (ALTA)** carrinho com mais de um pedido saía só com o 1º e total parcial | aviso de venda espera ~3 min (`SALE_NOTICE_DELAY_MS`), sem `deliver` na hora; `loadMlSaleView` monta com os pedidos **pagos** do carrinho no momento do envio | P1: 2 pedidos em sequência ⇒ nada na hora, 1 e-mail com os dois itens e R$ 445,00 |
| **M-1** e-mail e "Tarifa" somavam só os itens que vieram | total `null` quando algum pedido do grupo tem total desconhecido ("total desconhecido" no assunto + aviso no corpo); tarifa da tela só é conhecida se o total do pedido é conhecido | P2 + teste de tela sobre a linha da tarifa |
| **M-2** cancelar UM pedido virava "carrinho cancelado… não envie" | chave por pedido; texto parcial "os outros continuam valendo"; "A carrinho" corrigido | P9 (parcial e total) |
| **B-1** "venda cancelada" saía sem a venda ter sido avisada | cancelamento só com o aviso da venda em `sent` | P3 |
| B-4 arquivos de teste no commit | `.private-uploads-arq37` saiu do Git; `.private-uploads*/` no `.gitignore` | — |
| B-6 docs | esta seção, §13.4, R-219, R-160 e §21 | — |

### 22.2 Impacto, falhas e rollback

- Impacto: nenhum em checkout, pagamento, estoque, pedido da loja, Financeiro ou ML. Um e-mail interno a mais para o dono.
- Falhas: o aviso é enfileirado **depois** do commit do espelho e protegido — se falhar, a leitura do ML segue (o `retry-notifications`
  reenvia o que ficou pendente); aviso repetido ou dois workers ⇒ uma linha na fila; venda que deixou de valer antes do envio não sai
  como "nova venda"; enxurrada ⇒ teto por hora.
- Rollback: "Desligar avisos de venda" no painel (na hora) ou reverter o PR. Nada a desfazer no banco.

### 22.3 Provas

`tests/db/ml-sale-notice.test.ts` (antes: os 4 cenários de disparo falham — `docs/evidence/ml-etapa1/before-d.log`; depois: `after-d.log`).
Capturas do e-mail (1440 e 390, dados fictícios): `portfolio/2026-11-12-mercado-livre-etapa1/depois/depois-11-email-nova-venda-ml-*` e
`depois-12-email-venda-cancelada-ml-*`.
