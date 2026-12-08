# Retirada expressa por aplicativo (Uber, 99, motoboy) — PLANO

> [Índice da documentação](../README.md) › Funcionalidades › **Retirada expressa — plano**

> **Plano, com a implementação em §12: partes A a E no código, chave DESLIGADA. Ligar depende de revisão, do segredo no servidor e da compra-teste real.** Autor do plano: Arquiteto 22 (01/11/2026), a pedido do dono,
> coordenado pela Coordenação Infinity 7. Base: `main` @ `769a96ff`. Toca **dinheiro, pedido, estoque, acesso e dado pessoal** →
> rito do `CLAUDE.md` (teste antes, cenários de falha, impacto e rollback escritos antes, revisão independente, revisão financeira
> e de segurança). Desenhos das telas (para o "sim" do dono): `coordenacao\capturas-arq22\` (`index.html`).

## 0. Resumo em linguagem simples

O dono quer que, quem está em São Paulo e precisa da peça "agora", compre no site, receba um **código**, chame um Uber/99/motoboy por
conta própria, e o motorista pegue a peça na loja falando o código. Isso vira diferencial (e propaganda) contra o Mercado Livre.

Como vai funcionar, em 5 linhas:
1. Uma entrega nova no checkout, **"Retirada expressa"**, sem cobrança da loja e com a **corrida por conta do cliente** (nunca aparece "Grátis": decisão 15), só para CEP de São Paulo capital, só para itens em estoque físico e que cabem em moto.
2. O **endereço da loja e o código de 6 dígitos** só aparecem na página do pedido **depois do pagamento APROVADO**.
3. O dono, no painel, digita o código que o motorista falou; o sistema confere (5 erros bloqueiam) e **só então** marca "entregue". **O código é a PROVA de que a Infinity entregou o produto ao motorista do cliente**: sem código, a peça não sai; data, hora e quem confirmou ficam registrados e o cliente vê "Retirado em DD/MM às HH:MM, confirmado com o código".
4. Cliente e loja se falam pelo **WhatsApp da loja** com a mensagem já preenchida (Etapa 1). **Em destaque, junto com o código:** depois de chamar o Uber, 99 ou outro app, o cliente deve **mandar o LINK DE ACOMPANHAMENTO da corrida** pelo WhatsApp da loja. Chat próprio no site é a Etapa 2.
5. É uma **funcionalidade à parte** da loja (módulo próprio `src/modules/pickup-express`, chave liga/desliga no painel, **desligada por padrão**), que pode ser tirada sem afetar o resto (§7.6).
5. O direito de arrependimento (7 dias) continua e **conta a partir da retirada**.

Entrega em **4 PRs de código** depois do subsídio de frete (R-190, Arquiteto 21), com a opção **desligada** até o painel de entrega
estar pronto (§8). Nenhuma decisão do dono fica escondida: as decisões do dono estão no §10.

## 1. O que já existe (conferido no código da `main` @ `769a96ff`)

| Achado | Onde | Consequência para o plano |
|---|---|---|
| "Retirar na loja" existe: `PickupProvider` (id `pickup`), só com `store.pickup_address` preenchido; sempre entra na cotação | `src/integrations/shipping/pickup/pickup-provider.ts`, `shipping.service.ts` (`quoteShipping`, `registry`), `config/shipping.ts` | A retirada expressa é um **provedor novo** (`pickup_express`); o antigo continua como "retirar você mesmo, sem pressa" |
| O **endereço completo vai no `note` da opção** e aparece no checkout **antes** do pagamento | `pickup-provider.ts` linha do `quote()`; `checkout-flow.tsx` (`o.note`) | O novo provedor **não** põe endereço no `note`. **O antigo também passa a esconder o endereço até o pagamento aprovado** (decisão do dono, 01/11 — §10, item 11): o `note` do `PickupProvider` deixa de levar o endereço e a página do pedido mostra o endereço (sem código) só com `canRevealPickup` (§3.2) |
| Não existe horário de funcionamento em nenhuma configuração | busca por `store.hours` sem resultado | Criar configuração de horário (§2.5) |
| **Pedido de retirada hoje não tem como ser "entregue" de forma limpa:** `paid → preparing → shipped` exige um registro de envio (`Shipment`: transportadora/rastreio) | `orders.service.ts` `changeOrderStatus` ("Registre a expedição… antes de marcar como enviado") e `config/order-status.ts` (`preparing → shipped`, nunca `→ delivered`) | Precisa de um caminho próprio e seguro "retirado" (§4.3), sem enviar falso rastreio |
| O **estoque é baixado no pagamento** (`stockConsumedStatuses` inclui `paid`) | `config/order-status.ts` | "Baixa de estoque" na retirada **já aconteceu** no pagamento; marcar retirado não mexe em estoque (só cancelar/estornar devolve) |
| O prazo de arrependimento conta da **entrega** (`deliveredAt`); sem data de entrega, a janela fica aberta (lado seguro) | `after-sales-model.ts` `withdrawalWindow`, `config/after-sales.ts` (`withdrawalDays: 7`) | "Retirado" deve gravar `deliveredAt` = hora da retirada |
| A trava do banco R-38 considera a mercadoria "saída" por `shipped_at`/`delivered_at`/status `delivered`/envio postado | `prisma/migrations/20261011120000_r38_review_guards` | Pedido retirado precisa de `deliveredAt` preenchido para o estorno exigir devolução (§4.3); o PR C prova isso com teste de banco |
| Telefone já é obrigatório no checkout (`phone`, 10–20 caracteres) | `checkout.service.ts` schema | Não precisa coletar telefone novo; o WhatsApp do pedido existe |
| Botão de WhatsApp com mensagem **genérica por padrão**; número do pedido só se o cliente marcar, nunca nome/e-mail/endereço/código | `src/components/store/whatsapp-choice.tsx`; link base `storeContact().whatsappUrl` (`store-contact.ts`) | Decisão do dono: aqui a mensagem já vai com o **nº do pedido** (§2.4), com o texto visível antes; **nunca** código, nome ou endereço |
| "Falar com o cliente": conversa loja↔cliente **presa ao pedido**, com aviso por e-mail sem o texto, limite de e-mails, "Equipe Infinity", nota de segurança fixa | `src/modules/support/`, `docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md` (R-120), bloco `EntityConversation` na página do pedido | Base da Etapa 2 (§6): **não criar chat do zero** |
| Aviso de venda por e-mail para o dono quando o pedido é pago (assunto com prazo de despacho) | `AVISO_DE_VENDA.md`, `notifications.service.ts` | Variante "⚡ RETIRADA EXPRESSA" com horário (§4.1); e-mail não é rápido o bastante sozinho → painel + WhatsApp |
| Pagamento: Checkout Pro com cartão e Pix (boleto excluído), reserva de estoque de 30 min | `config/checkout-pro.ts` | Sem boleto, o pagamento é rápido; a regra "só revela depois de APROVADO" continua valendo para cartão em análise |
| Painel de impacto (#59) e código do aplicativo (2FA, `requireStepUp`) exigidos para mexer em endereço de retirada | `config/admin-actions.ts`, `admin-action-impact.ts`, `admin/frete/actions.ts` | Configurar e **gerar código novo** entram nesses dois mecanismos |
| Dependência de ordem: o **subsídio de frete (R-190, Arquiteto 21)** mexe em `shipping.service.ts` e no checkout | combinado com a coordenação | Nenhum código desta etapa antes dele (§8) |

## 2. Fluxo do cliente

### 2.1 Quando a opção existe (regra única no servidor, função pura testável)
`expressPickupEligibility(cart|offer, destinationZip, now)` devolve `{ available, reasons[], openNow, readyBy }`:
- chave geral **ligada** (`pickup.express.enabled`; o dono desliga num dia que não esteja na loja);
- CEP de **São Paulo capital** (`01000-000…05999-999` e `08000-000…08499-999`, configurável; conferir os intervalos antes de publicar — §10, item 2);
- **todos** os itens em **estoque físico disponível** (nada sob encomenda, `backorder` ou reservado por outro) — o servidor confere com a mesma fonte de estoque do checkout;
- **cabe em moto**: soma dos pesos ≤ `maxWeightGrams` (padrão proposto 10 kg) e maior lado ≤ `maxSideMm` (50 cm); produto sem peso/medida **não** é elegível (nada inventado);
- dentro ou fora do horário **não impede a compra**, só muda o texto (§2.5; decisão do dono: mostrar com aviso — §10, item 6).
Preço sempre `0` com `priceStatus: "free"` só no cálculo (a loja não cobra); **na tela nunca é "Grátis"**: o rótulo próprio `priceLabel` mostra "Corrida por sua conta", com a linha "Você chama e paga o Uber, 99 ou motoboy direto no app" (decisão 15). O subsídio de frete do R-190 **não se aplica** (não há frete da loja); o PR A prova isso com teste.

### 2.2 Vitrine (desenhos: `01-vitrine.html`)
- **Faixa** acima do cabeçalho em todas as páginas: "⚡ Precisa hoje? Retire em minutos em São Paulo" (liga/desliga no painel; some se a chave geral estiver desligada).
- **Home:** bloco "Painel parado? Retire hoje" com 3 passos. Comparativo com marketplace **sem citar marca** e só com fatos que o dono confirme (publicidade comparativa deve ser verdadeira e comprovável — CDC art. 37; ver §5).
- **Produto:** selo "⚡ Retirada expressa em SP" ao lado de "Em estoque" **só se** o produto for elegível (estoque físico + cabe em moto); a estimativa de frete por CEP (que já existe, `quoteOfferShipping`) ganha a linha "Retirada expressa" quando o CEP é de SP capital.
- **Carrinho:** cartão "Precisa hoje?" com campo de CEP. Se algum item não serve, diz **qual e por quê** (não esconde).
- Os textos dizem "Uber, 99 ou motoboy" **sem logos** e sem sugerir parceria: a loja não contrata nem recomenda um app (§5).

### 2.3 Checkout (desenhos: `02-checkout.html`)
- Passo "Entrega": cartão da retirada expressa **no topo da lista** (quando disponível), com: prazo ("pronto em ~1 h depois do pagamento, dentro do horário"), horário, "como funciona" em 3 linhas, e um **aviso fixo**: "entregamos o pedido a quem disser o código; não compartilhe com ninguém além do motorista".
- O cartão diz com todas as letras (decisão do dono, 01/11): **"O código é a confirmação de que a Infinity entregou o produto ao seu motorista. Sem o código, a peça não sai"** e **"depois de chamar o app, mande o link de acompanhamento da corrida pelo WhatsApp da loja"**.
- **Caixa de ciente obrigatória** ("Entendi como funciona a retirada por aplicativo", com link para as regras). O aceite fica gravado no pedido (data/hora, em `shippingSelected` e na linha de retirada — §7.1).
- **Não** mostra o endereço da loja, só a região ("Retirada na região do Jabaquara, São Paulo/SP": decisão 16).
- Fora do horário: o cartão diz "Loja fechada agora. Você paga hoje e retira amanhã a partir das 9h" e o botão repete a informação. O cliente nunca paga achando que retira em 1 h e descobre depois (CDC art. 31 e 35).
- Item inelegível / CEP fora de SP / chave desligada: a opção **não aparece**; só quando algum item é o motivo, mostramos qual.
- O preço e a elegibilidade são **recalculados no servidor** na finalização (como já é com o frete: o navegador só manda o identificador `pickup_express:express`).

### 2.4 Depois do pagamento APROVADO (desenhos: `03-pedido-pago.html`)
Cartão novo na página do pedido existente (`/pedido/[id]` e a versão da conta `/minha-conta/pedidos/[numero]`), com o **mesmo controle de acesso de hoje** (cookie do pedido ou conta dona — R-71/R-87). Mostra, **somente** quando o pagamento está aprovado e o pedido não tem bloqueio de estorno/cobrança:
- **código de 6 dígitos** grande, com "Copiar" e "Tela cheia" (para mostrar ao motorista), e logo abaixo a frase: "**Este código é a prova de que a Infinity entregou o produto ao seu motorista. Sem ele, a peça não sai.**";
- **EM DESTAQUE, colado ao código** (faixa de cor própria, antes do endereço): "**Depois de chamar o Uber, o 99 ou outro app, mande o LINK DE ACOMPANHAMENTO da corrida pelo WhatsApp da loja.**" — com o botão do WhatsApp logo abaixo, já com o texto pronto (o link da corrida é colado pelo cliente; o sistema **não lê nem valida** o link, ele só chega na conversa do WhatsApp);
- **endereço completo** da loja, "Copiar endereço", "Abrir no mapa", e as **instruções de chegada** (campo do dono: "toque a campainha, aguarde na calçada" — para o motorista não entrar);
- **horário**: "hoje até 18h" ou "amanhã a partir das 9h", e "pronto a partir de HH:MM" (pagamento + prazo);
- **"Como pedir o motorista"** (3 passos: corrida de moto/entrega no app, endereço da loja como origem, falar "pedido 1234" + código; "a corrida é por sua conta");
- campo opcional **"Quem vai retirar"** (nome do motorista, até 60 caracteres) — só ajuda o dono a conferir (§3.4);
- botão **"Avisar a loja pelo WhatsApp"**: `https://wa.me/<número da loja>?text=` com "Olá! Sou o cliente do pedido nº 1234 (retirada expressa). Chamei o app e o link de acompanhamento da corrida é: [cole aqui o link]. O motorista deve chegar por volta das ___h." — texto **visível antes**, com o espaço para colar o link, sem código, nome, e-mail ou endereço, link comum (nada abre sozinho). Reaproveita `WhatsAppChoice` com o contexto marcado por padrão neste caso (a regra "genérica por padrão" muda só aqui, por decisão do dono);
- bloco de **arrependimento**: "7 dias a partir da retirada".
Estados: aguardando pagamento (sem endereço nem código, código "••• •••"), aprovado com loja aberta, aprovado com loja fechada ("pode retirar amanhã, 9h"), **retirado** ("**Retirado em DD/MM às HH:MM, confirmado com o código**", sem mostrar o código de novo; botão "não reconheço esta retirada"), **passou do prazo sem retirar** (§2.6).
**E-mail:** o e-mail "pagamento aprovado" ganha, em destaque, "veja o endereço e o código na página do pedido" **e** "depois de chamar o app, mande o link de acompanhamento da corrida pelo WhatsApp da loja" (com o botão do WhatsApp). **Nunca** leva o código nem o endereço completo (lição do R-111: e-mail digitado errado não pode entregar a peça). O e-mail de "retirado" repete "Retirado em DD/MM às HH:MM, confirmado com o código".

### 2.5 Horário e prazo (configurações novas, sem inventar valores)
`pickup.express.hours`: por dia da semana (abre/fecha, ou fechado), mais datas fechadas (feriado) e "última retirada X min antes de fechar". Padrão **proposto**, não aplicado: seg–sex 9–18, sáb 9–13, dom fechado, prazo de preparo 60 min. Fuso `America/Sao_Paulo`, calculado no servidor, em função pura (`openNow`, `nextOpening`, `readyBy`) com teste de borda (meia-noite, virada de horário, feriado).
Enquanto o dono não preencher horário, prazo e endereço, a prontidão (`readiness.ts`) mostra **BLOCKED** para a chave e a opção **não aparece** (padrão desligado, como o `pickup` hoje).

### 2.6 Peça separada e ninguém retira
Nada é cancelado nem estornado sozinho (regra do projeto: dinheiro só sai por decisão de uma pessoa). Depois de `pickup.express.stale_days` (proposto: 3 dias) o cliente vê "sua peça está separada há 3 dias" e o dono vê o pedido em destaque no painel (atenção). A decisão (cancelar com estorno, combinar outro prazo) é do dono, pelo fluxo normal de cancelamento/estorno.

## 3. Segurança e antifraude

### 3.1 Código de retirada
- **6 dígitos, por pedido, derivado no servidor:** `código = HMAC-SHA256(PICKUP_CODE_SECRET, orderId + ":" + versão)` reduzido a 6 dígitos. Não precisa ser guardado (a página do pedido reexibe o mesmo código, e recarregar não gera outro). Quem lê só o banco não vê código nenhum (precisa do segredo). Alternativa descartada: código aleatório guardado em claro (vazamento do banco revela todos os códigos ativos).
- **Segredo novo `PICKUP_CODE_SECRET`** em `config/env.ts` (mínimo 32 caracteres, produção exige), `.env.example`, segredos do servidor e prontidão (BLOCKED sem ele quando a chave está ligada). Trocar o segredo invalida códigos em aberto: por isso existe "gerar código novo" (§3.3) e a troca de segredo tem aviso no guia de operação.
- **O dono nunca vê o código do cliente.** Digita o que o motorista falou. Isso protege contra sessão do painel tomada: o invasor não lê códigos.
- **Conferência:** `timingSafeEqual`; tentativa conta **dentro da transação, com a linha travada** (`FOR UPDATE`): 5 erros → bloqueado até alguém usar "gerar código novo". Contador por pedido (não por IP), mais limite por usuário do painel. Tentativa errada grava na auditoria **só o resultado, nunca o texto digitado**.
- 6 dígitos bastam porque o atacante precisa do **nº do pedido + código**, tem **5 chances por pedido** e o dono ainda olha para o motorista; 1 em 200 mil por pedido é o teto de um chute às cegas, e ele ainda precisaria saber o nº do pedido. A decisão do §10 (item 8, valor alto) cobre o caso que o dono quiser mais forte.

### 3.2 Nada sai antes do pagamento aprovado
Um **único lugar** decide (`canRevealPickup(order)` e `canCollectPickup(order)`), usado pela página, pelo e-mail e pelo painel:
- `status ∈ {paid, preparing}` **e** `settledPaymentId` preenchido **e** sem `orderFulfillmentBlocks` (estorno em andamento, cobrança em disputa do Checkout Pro) **e** sem exceção de estoque aberta (R-37) **e** sem pedido de cancelamento ativo (`shippingHold`).
- Pagamento tardio/estorno parcial/cobrança desconhecida: segue a regra do projeto — **lado seguro**: não revela, não entrega, pede revisão humana.
- Reserva de 30 min sem pagamento vence como hoje; pedido cancelado/expirado nunca revela nada.

### 3.3 O motorista não tem o código
**Não entrega.** O painel oferece: (a) **chamar o cliente no WhatsApp do pedido**; (b) **"Gerar código novo"** (pede o código do aplicativo/2FA — `requireStepUp`, ação nova no registro de impacto): sobe `versão`, zera tentativas e desbloqueia; o cliente vê o código novo na página (o antigo deixa de valer na hora); auditado com o nome de quem gerou. Nunca se dita código por WhatsApp (a loja não pede nem recebe código por mensagem).

### 3.4 Um app buscando o pedido de outra pessoa
- Sem **nº do pedido + código** não há entrega. Código só aparece a quem tem o acesso do pedido (cookie/conta/código por e-mail).
- Conferência suave: se o cliente informou "quem vai retirar", o painel mostra o nome para o dono comparar com o motorista; **divergência não bloqueia** (apps variam) mas fica registrada em nota.
- **Pedido de valor alto** (limite configurável; decisão do dono: R$ 1.500 — §10, item 8): o botão "entregar" só habilita depois de o dono marcar "confirmei com o cliente pelo WhatsApp", e isso fica gravado.
- Aviso de **retirada não reconhecida** na página do pedido ("não reconheço esta retirada"), que abre conversa com a loja e marca o pedido para atenção.
- Entrega no portão/calçada, nunca para dentro de casa; instruções de chegada no cartão (§2.4).

### 3.5 Dados pessoais (LGPD)
- Mínimo necessário: nome, e-mail, telefone do pedido (já coletados). **Novo:** "quem vai retirar" (nome do motorista, opcional, ≤ 60 caracteres) — dado de terceiro; finalidade única (conferir a entrega); **sem documento, sem foto, sem placa**.
- O campo entra na **anonimização/limpeza por prazo** existente ([`R-08_LGPD_DIREITOS_DO_TITULAR.md`](../05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md), [`R-08_L4_GUARDA_E_REGISTRO.md`](../05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md)): some junto com o pedido anonimizado; entra na exportação "meus dados".
- O código, o segredo e o texto digitado **nunca** vão para log, auditoria, e-mail, WhatsApp, URL ou analytics. Página do pedido continua `noindex`.
- Mascaramento no painel como hoje (telefone completo só a quem tem `customers.read`).
- O endereço da loja é do dono e ele aceitou que seja público; mesmo assim só aparece depois do pagamento (menos curiosos, menos raspagem). **Decisão do dono (01/11):** o endereço de retirada é o **mesmo** do rodapé/Empresa (residencial, aceito como público); então esconder antes do pagamento é **só cosmético** (RE-12) e o PR D/B não deve inventar endereço separado — o PR B só confere onde `store.address` aparece (rodapé, dados estruturados do SEO, feed do Google) para não haver surpresa. O Decreto 7.962/2013 (art. 2º) exige endereço físico do fornecedor visível de qualquer forma.

## 4. Painel do dono (desenhos: `04-painel.html`)

### 4.1 Ver os pedidos "retirada expressa"
- **Aviso de venda por e-mail** com assunto "⚡ Retirada expressa nº N — cliente pode chegar a partir de HH:MM" (mesmo código do `AVISO_DE_VENDA`, só a variante do assunto/linha de entrega).
- `/admin/pedidos`: faixa "⚡ N retiradas esperando" + filtro **"Retirada expressa"** + coluna de situação (`Esperando o motorista`, `Separado, pronto`, `Bloqueado`, `Passou do prazo`). Contador no menu (`admin-menu.ts`) e item na central de atenção (`config/attention.ts`).
- Na Etapa 1 **não há notificação no celular além do e-mail e do WhatsApp do cliente**: por isso o aviso de venda é o gatilho e o painel mostra a fila; o push do celular é Etapa 2.

### 4.2 Detalhe do pedido: bloco "Entrega ao motorista"
No topo de `/admin/pedidos/[id]`: dados do cliente (mascarados como hoje), itens, pago em, "quem vai retirar", botão **"✔ Separei os itens"** (leva `paid → preparing` **pelo caminho que já existe**, `changeOrderStatus`, com todos os bloqueios) e o campo do código com **"Conferir código e entregar"**.
O botão de entrega **some, com o motivo**, se: pagamento não aprovado, estorno/cobrança bloqueando, exceção de estoque, cancelamento em andamento, bloqueado por tentativas, ou valor alto sem confirmação. Permissão: `orders.status` (a mesma de despachar).

### 4.3 Marcar como retirado (estado, estoque e dinheiro corretos)
**O código digitado é a prova de entrega e não há outro caminho:** a retirada expressa só vira "entregue" por este serviço — o botão genérico de status do painel recusa pedido `pickup_express` (com a mensagem "use Conferir código e entregar"), para ninguém marcar "entregue" sem código. Fica gravado **data/hora e quem confirmou** (`collected_at`, `collected_by_user_id`, auditoria), e o cliente vê "Retirado em DD/MM às HH:MM, confirmado com o código".
Serviço novo `collectPickup(user, orderId, code)` no módulo `pickup-express` (usa `lockOrder` e as travas de `orders.service.ts`; a transição `→ delivered` é feita aqui), **uma transação, pedido travado**:
1. confere provedor `pickup_express`, status `paid`/`preparing`, `canCollectPickup`;
2. trava a linha da retirada, confere bloqueio e tentativas; compara o código;
3. **certo:** `status = delivered`, `shippedAt = deliveredAt = agora`, retirada `collected` (quem, quando); **sem criar envio de mentira** (sem transportadora/rastreio). A transição `paid|preparing → delivered` fica só neste serviço (`pickupCollectTransitions` mora no módulo `pickup-express`; `orderTransitions` e o fluxo de envio **não mudam**, e o botão genérico de status recusa pedido de retirada expressa);
4. auditoria `order.pickup.collected` (antes/depois, ator); e-mail "retirado" depois do commit pela fila existente (comprovante + 7 dias);
5. **idempotente:** clique duplo/segunda aba em pedido já retirado devolve "já entregue" sem repetir efeito;
6. estoque: **não mexe** (já foi baixado no pagamento); cancelar/estornar depois continua devolvendo estoque pelas regras atuais.
Verificar com teste de banco que a trava do R-38 trata o pedido retirado como "mercadoria saiu" (exige devolução antes de estornar, §5).

### 4.4 Configuração
Em **Frete → "Retirada expressa"** (mesma tela, mesmo 2FA e painel de impacto de hoje): chave liga/desliga, horário/feriados, prazo de preparo, limites de peso/lado, faixas de CEP, endereço de retirada e instruções de chegada, valor alto, dias para "esperando há muito tempo". Mudou endereço/horário → alerta de segurança ao dono, como o `store.pickup_address` já faz (`security-alerts`).

## 5. Regras legais (a conferir pelo revisor; não é parecer jurídico)

| Tema | Regra e como o plano cumpre |
|---|---|
| **Arrependimento** (CDC art. 49; Decreto 7.962/2013 art. 5º) | Compra pela internet = 7 dias **a partir do recebimento**; comprar online e retirar na loja **não tira** o direito. O prazo conta da retirada (`deliveredAt`). Sem retirada, a janela fica aberta (lado seguro). O texto da página e do e-mail diz isso. Devolução: segue o fluxo atual de pós-venda; para pedido retirado, o texto de "como devolver" diz "trazer à loja ou combinar pelo WhatsApp" (hoje fala de etiqueta). Estorno por arrependimento: regra já decidida em 11/10 (quando o produto voltar) — **não muda**. |
| **Oferta e prazo claros** (CDC art. 6º III, 30, 31, 35) | Horário, prazo ("em até X min dentro do horário"), onde vale (SP capital) e quem paga a corrida aparecem **antes** de pagar. Prazo prometido e não cumprido = consumidor pode exigir cumprimento, outro produto equivalente ou cancelamento com estorno (art. 35): o painel destaca pedido que passou de `readyBy`, e a promessa só vale dentro do horário. |
| **Informações do fornecedor** (Decreto 7.962 art. 2º) | Endereço físico e CNPJ continuam visíveis nos dados legais da loja; esconder o endereço de retirada antes do pagamento não pode ocultar o endereço legal. |
| **Entrega a terceiro / risco** | Texto curto aceito no checkout: a loja entrega a quem apresentar o **nº e o código**, e isso vale como entrega ao cliente; a corrida é contratada pelo cliente — a loja **não contrata, não recomenda e não responde** pelo app ou pelo motorista. A loja responde por **conferir o código direito** (daí a conferência no servidor e a auditoria). Revisar o texto com advogado se o dono quiser (pergunta fora do sim/não). |
| **Marcas de terceiros** | Citar "Uber, 99" apenas como referência, **sem logos** e sem sugerir parceria. |
| **Publicidade comparativa** (CDC art. 37; regras do CONAR) | Só fatos verdadeiros e comprováveis ("a partir de 1–3 dias úteis"), **sem citar a marca** nem desmerecer. O dono confirma os fatos antes de publicar (§10, item 7). |
| **Nota fiscal** | Segue o fluxo atual (emitida à mão, declarada na prontidão). Combinar se a nota vai junto com a peça: o cartão "como pedir" não promete nota no ato (usar o aviso fiscal que já existe). |
| **Pagamento** | Só Pix e cartão (boleto excluído). Retirada só **depois de APROVADO**; análise do cartão em andamento = não revela. |

## 6. Etapa 2 — chat próprio no site (só registro; não entra na primeira entrega)

**O que já existe e se reaproveita:** o módulo `support` (conversa presa ao pedido, e-mail de aviso sem o texto, nota de segurança fixa, resposta do cliente pela página do pedido, "Atendimento" no painel). Falta tempo real e aviso imediato. Criar tudo do zero seria duplicar fonte de verdade (regra do projeto).
**Requisitos mínimos:**
1. **Aviso no celular do dono:** notificação do navegador (Web Push) com o site do painel instalado como aplicativo (PWA); fallback para e-mail/WhatsApp. Precisa de permissão do dono e de chaves VAPID (segredo novo, outra análise).
2. **Caixa de entrada no painel** (Atendimento já existe): filtro "Retirada expressa", contador não lido, mensagens prontas ("Pode vir, já separei").
3. **Histórico preso ao pedido** (um caso por pedido, sem misturar; índice único já existe) e visível ao cliente na própria página do pedido.
4. **Cliente pode iniciar** a conversa (hoje só a loja inicia): limite de mensagens por pedido/hora, só texto, sem anexos na primeira versão, mesma nota "a Infinity nunca pede senha, código ou pagamento por aqui".
5. **Atualização quase em tempo real** (sondagem curta ou SSE) enquanto a página do pedido está aberta.
6. **Retenção/LGPD:** mesmo prazo do Atendimento; entra na exportação e anonimização.
**Relação com a Infinity AI e o atendente com IA (PRs #15/#17/#19/#23 — não alterados por este plano):**
- A trilha de IA existente (o arquivo `AI_AGENT_ARCHITECTURE.md`, em `docs/` das branches `infinity-ai-*`, **não** na `main`) é o **agente operacional do painel** (consulta e propostas confirmadas por humano). O **atendente com IA para o cliente** é outra peça, ainda sem desenho.
- Contrato proposto para quando existir: o atendente lê/escreve **na mesma conversa do pedido** (mesma tabela, mesma fonte de verdade); responde dúvidas fora do horário; **nunca** vê o `PICKUP_CODE_SECRET`, o código ou o texto digitado na conferência; **nunca** chama `collectPickup`, gera código novo, libera retirada, estorna ou cancela; qualquer ação sensível vira "pedir a um humano".
- As migrations da IA têm faixa de datas reservada (START_HERE §10); a migration desta funcionalidade usa data **posterior** à última da `main` e de todo PR aberto (conferir no dia).

## 7. Desenho técnico, impacto, falhas e rollback (escritos antes do código)

### 7.1 Dados
- **Migration aditiva** `pickup_handoffs` (uma linha por pedido de retirada expressa): `order_id` único (FK `Restrict`), `code_version` (int, padrão 1), `status` (`pending` · `ready` · `collected` · `voided`, com CHECK), `failed_attempts`, `locked_at`, `ready_at`, `collected_at`, `collected_by_user_id`, `pickup_person_note` (≤ 60), `terms_accepted_at`, `high_value_confirmed_at/by`, timestamps. Nenhuma coluna nova em `orders` e **nenhum valor novo no enum `OrderStatus`** (alternativa descartada: enum novo toca todos os rótulos, transições, relatórios e travas do banco).
- A linha nasce na **mesma transação do `placeOrder`** quando a opção escolhida é `pickup_express` (com o aceite), com `pending`. "Revelar" é sempre uma **leitura calculada** de `canRevealPickup(order)`, nunca um campo que alguém "liga".
- Configurações novas (`settings`, sem migration): `pickup.express.*` (§4.4), seed só cria o que falta.
- Rollback SQL em `docs/rollback/<timestamp>_pickup_handoffs.down.sql`.

### 7.2 Cenários de falha
| Cenário | Comportamento esperado |
|---|---|
| Clique duplo em "Conferir e entregar" / duas abas | uma retirada só; a 2ª devolve "já entregue"; 1 auditoria |
| Código errado 5× | bloqueia; só "gerar código novo" (2FA) desbloqueia; nada vira entregue |
| Resposta perdida (rede cai após o commit) | reabrir o pedido mostra "entregue"; reenviar o mesmo código é inofensivo |
| Pagamento aprovado depois de o pedido ter expirado | cai na regra existente (exceção de estoque R-37): **não revela, não entrega** até uma pessoa resolver |
| Estorno/disputa em andamento ao chegar o motorista | `orderFulfillmentBlocks`: botão some com motivo; sem entrega |
| Cliente pede cancelamento antes de retirar | `shippingHold`: bloqueia entrega; decisão humana |
| Cobrança com resultado desconhecido | trata como não aprovada para fins de retirada (lado seguro) |
| Provedor de pagamento fora | pedido fica `awaiting_payment`; nada revelado |
| Pessoa A abre o pedido da pessoa B | acesso negado como hoje (cookie/conta); sem código, sem endereço |
| CEP em SP mas item grande/encomenda | opção some com o motivo; servidor recusa mesmo se o navegador forçar o identificador |
| Loja fecha entre escolher e pagar | pagamento ok, página diz "amanhã 9h"; o checkout já avisou no passo anterior |
| Dono perde o 2FA | procedimento atual do plano de emergência; código novo não sai sem 2FA |
| `PICKUP_CODE_SECRET` trocado/perdido | códigos em aberto param de bater; "gerar código novo" resolve pedido a pedido; prontidão avisa se o segredo faltar |
| Motorista chega, loja fechada | cartão já avisava; nenhum efeito no sistema |

### 7.3 Testes que nascem ANTES do código (falham antes, passam depois)
Elegibilidade (CEP, estoque, peso, horário, fuso/virada de dia); código determinístico e comparação em tempo constante; **nenhum caminho** devolve código/endereço com pedido não pago/cancelado/estornado/bloqueado (inclusive e-mail, página, WhatsApp e API); `collectPickup` (sucesso, 5 erros, duplo clique, concorrência com estorno e com cancelamento — banco `_test`); trava do banco R-38 com pedido retirado; "gerar código novo" invalida o antigo; o `note` da opção não contém endereço; subsídio R-190 não incide na expressa; acesso de outra pessoa ao pedido; auditoria sem o texto digitado; estático: o texto do WhatsApp nunca contém código; E2E: compra → pagamento fixture → revela → painel entrega.

### 7.4 Rollback
1. **Primeiro passo, sempre:** desligar `pickup.express.enabled` (some do checkout/vitrine na hora; não depende de deploy).
   **Segredo (M-1 da revisão do #214):** nunca trocar o `PICKUP_CODE_SECRET` com retirada pendente: o código vem dele, então todos os códigos em aberto mudam em silêncio. Antes de trocar, confira `/admin/pedidos?retirada=expressa` vazio; a prontidão e a tela de Frete avisam quando há pendência. Não há rotação automática. Exportar `pickup_handoffs` antes de rodar o `down.sql` (ele apaga também a linha dos já retirados; a prova segue na auditoria `order.pickup.collected`).
2. Pedidos express já pagos e não retirados: o dono **resolve antes** (entrega, ou cancela com estorno) — o serviço `collectPickup` e a tela continuam no código enquanto houver pendência.
3. Só com zero retiradas em aberto: reverter o código e rodar o `down.sql`. **Nunca** reverter o código com pedido express pago em aberto (ficaria sem caminho de entrega).
4. Banco: tabela aditiva; sem alterar dados de pedido.

### 7.5 Impacto (resumo)
Toca: cotação de frete, checkout, página do pedido (loja e conta), e-mails, aviso de venda, painel de pedidos, configurações e prontidão, estado do pedido (nova transição só via serviço), LGPD (campo novo), segredos do servidor. **Não toca:** pagamento, estoque, estorno (apenas lê os bloqueios), Infinity AI.

### 7.6 Funcionalidade à parte (decisão do dono, 01/11): módulo próprio, desligado por padrão
- **Módulo único `src/modules/pickup-express/`** com tudo da funcionalidade: regras puras (elegibilidade, horário, código), serviço (`collectPickup`, `markPickupReady`, `resetPickupCode`, `canRevealPickup`/`canCollectPickup`), leitura para as telas e textos. Config em `config/pickup-express.ts`; provedor em `src/integrations/shipping/pickup-express/` atrás da porta `ShippingProvider`. O resto da loja só **chama** o módulo em pontos de contato pequenos e identificados (cotação, `placeOrder`, página do pedido, e-mail, bloco do painel), sempre protegidos pela chave.
- **Chave `pickup.express.enabled` no painel, desligada por padrão** (banco novo e existente). Desligada: nada aparece na loja (faixa, selo, opção), o provedor devolve vazio, e o painel não mostra o bloco; **pedidos já pagos continuam resolvíveis** (§7.4).
- **Pode ser retirada sem afetar a loja:** nenhuma coluna nova em `orders`, nenhum valor novo no enum, nenhuma regra nova em pagamento/estoque; a única tabela é a `pickup_handoffs` (aditiva). Um teste estático garante que **só** os pontos de contato listados importam o módulo (nada espalhado) e outro garante que, com a chave desligada, a cotação e o checkout ficam **idênticos** aos de hoje.
- **Volume baixo, sem otimização de escala agora** (decisão do dono): sem cache novo, sem fila nova, sem índice além dos de unicidade; leitura por pedido. Reavaliar só se o volume crescer.

## 8. Arquivos e ordem dos PRs

**Pré-requisito:** subsídio de frete (R-190, Arquiteto 21) integrado na `main` — ele mexe em `shipping.service.ts` e no checkout. Cada PR **parte da `main` atualizada**, atualiza os documentos que toca (CURRENT_STATE, PROJECT_CONTEXT, RISK_REGISTER, `docs/README.md`, MANUAL_DO_DONO) e o graphify, e segue as travas de merge do START_HERE §10. A opção fica **desligada por padrão** até o PR C estar integrado e o dono ligar.

| PR | Conteúdo | Arquivos principais | Visual? |
|---|---|---|---|
| **0 (este)** | plano + desenhos | `docs/03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md`, `docs/README.md`, `coordenacao/capturas-arq22/` | — |
| **A — base** (sem tela para o cliente) | regras puras, provedor, config, segredo, prontidão | `config/pickup-express.ts` (novo), `src/modules/pickup-express/` (novo: `model.ts` elegibilidade/horário/código, `index.ts` com a única porta de entrada), `src/integrations/shipping/pickup-express/pickup-express-provider.ts` (novo), teste estático de isolamento do módulo, `shipping.service.ts` (`registry`), `config/shipping.ts`, `config/env.ts` + `.env.example` (`PICKUP_CODE_SECRET`), `src/modules/ops/readiness.ts`, `prisma/seed` (settings), testes | não |
| **B — checkout e pedido** | migration, aceite, linha de retirada, cartão na página do pedido, e-mails, WhatsApp, **e esconder o endereço do "Retirar na loja" antigo até o pagamento (§10, item 11)** | `prisma/schema.prisma` + migration + `docs/rollback/*.down.sql`, `checkout.service.ts` (`placeOrder`), `src/modules/customers/order-view.ts`, `checkout-flow.tsx`, `purchase-model.ts`, `app/(storefront)/pedido/[id]/page.tsx` e `minha-conta/pedidos/[numero]/page.tsx`, `src/modules/notifications/email-copy.ts` + `notifications.service.ts`, `whatsapp-choice.tsx`, `pickup-provider.ts` (`note` sem endereço), anonimização LGPD | **sim** (checkout e pedido) |
| **C — painel de entrega** | conferir código, retirado, código novo, fila, configuração | `src/modules/pickup-express/service.ts` (`collectPickup`, `markPickupReady`, `resetPickupCode`, `pickupCollectTransitions` — usa `lockOrder` e as travas de `orders.service.ts`), `orders.service.ts` (só recusar o botão genérico de status para pedido `pickup_express`), `app/(admin)/admin/pedidos/[id]/page.tsx` e `actions.ts`, `admin/pedidos/page.tsx`, `admin/frete/page.tsx` + `actions.ts`, `shipping-admin.service.ts`, `config/admin-actions.ts` + `admin-action-impact.ts` + step-up, `admin-menu.ts`, `config/attention.ts`, `config/security-alerts.ts`, aviso de venda, testes de banco | **sim** (painel) |
| **D — vitrine** | faixa, home, produto, carrinho | `app/(storefront)/layout.tsx`, `app/(storefront)/page.tsx`, `src/components/store/product/purchase-panel.tsx` e `product-view.tsx`, `app/(storefront)/carrinho/`, `components/store/cart/`, `catalog.service.ts` (selo) | **sim** (pequenos checkpoints) |
| **E — ligar** | guia curto para o dono, Manual do dono, plano de emergência, compra-teste real no sandbox/produção com Pix | `docs/07-lancamento/MANUAL_DO_DONO.md`, `PLANO_DE_EMERGENCIA.md`, `LAUNCH_READINESS.md` | não |

Ordem: A → B → C → D → E. D pode andar em paralelo a C (arquivos diferentes). **Ninguém liga a chave** antes de C + E. Etapa 2 (chat) é trilha à parte, depois.

## 9. Riscos novos (R-193 a R-203 no RISK_REGISTER; R-204 e R-205 devolvidos à coordenação)

| Rótulo provisório | Descrição | Severidade sugerida |
|---|---|---|
| RE-1 (R-193) | Entrega à pessoa errada por código vazado/adivinhado; mitigação: 6 dígitos + 5 tentativas + nº do pedido + valor alto + auditoria | ALTA |
| RE-2 (R-194) | Revelar código/endereço com pagamento não aprovado, estornado ou em disputa (função única `canRevealPickup`, teste em todos os canais) | ALTA |
| RE-3 (R-195) | Nova transição `paid|preparing → delivered` fora do fluxo de envio pode burlar travas (R-37/R-38/disputa) — só pelo serviço, com teste de banco | ALTA |
| RE-4 (R-196) | Perda/troca do `PICKUP_CODE_SECRET` invalida códigos em aberto (operação) | MÉDIA |
| RE-5 (R-197) | Promessa de prazo (CDC art. 35): pedido pago sem preparar dentro do prazo gera direito a cancelar com estorno | MÉDIA |
| RE-6 (R-198) | Segurança física do dono (endereço, possivelmente residencial, e pessoas na porta): instruções de chegada, horário, entrega só no portão | MÉDIA |
| RE-7 (sem número: o campo ainda não existe; registrar quando o formulário entrar) | Dado pessoal de terceiro (nome do motorista) fora da anonimização — precisa entrar na limpeza e na exportação | MÉDIA |
| RE-8 (R-199) | Disponibilidade/regras de apps de terceiros (moto para entrega, volume, valor da corrida); a loja não controla | BAIXA |
| RE-9 (R-200) | Item no baú/mochila: peso/medida do cadastro errado deixa passar item que não cabe | BAIXA |
| RE-10 (R-201) | Devolução de pedido retirado sem etiqueta (texto de "como devolver" fala de envio) | BAIXA |
| RE-11 (R-202) | Publicidade comparativa e uso de marcas (Uber, 99, Mercado Livre) | BAIXA |
| RE-12 (sem número: coberto pelo R-192, endereço público aceito pelo dono) | Endereço de retirada igual ao legal/SEO: segredo antes do pagamento é cosmético | BAIXA |
| RE-13 (R-203) | Alertas só por e-mail na Etapa 1: dono pode demorar a ver; destaque de pedido atrasado no painel | BAIXA (Etapa 2) |

## 10. Decisões do dono (perguntas de sim/não respondidas em 01/11/2026: "tudo recomendado")

Registrado pela Coordenação Infinity 7. Valem como configuração **padrão** dos PRs de código (tudo editável no painel depois). As telas ainda **não** têm o "sim" visual formal: as capturas dos PRs B, C e D vão para o "sim" do dono.

| # | Pergunta | Decisão |
|---|---|---|
| 1 | Horário | **seg–sex 9h–18h, sábado 9h–13h**, domingo fechado |
| 2 | Onde vale | **só São Paulo capital** no começo (CEPs 01000–05999 e 08000–08499; Grande SP fica para depois) |
| 3 | Selo e faixa "Precisa hoje?" | **sim**: home, produto e carrinho |
| 4 | Limite para moto | **10 kg e 50 cm** no maior lado |
| 5 | Prazo prometido | **"pronto em até 60 min"** depois do pagamento, dentro do horário |
| 6 | Fora do horário | **mostrar a opção com aviso** ("retira amanhã a partir das 9h") |
| 7 | Comparativo com marketplace | **sim, sem citar a marca**, só fatos que o dono confirmar |
| 8 | Valor alto | **acima de R$ 1.500**: confirmação extra pelo WhatsApp antes de entregar ao motorista |
| 9 | Peça esquecida | **avisar o dono após 3 dias** sem retirada (nada é cancelado sozinho) |
| 10 | Endereço de retirada | **é o mesmo do rodapé/Empresa** (residencial, aceito como público) — ver §3.5 e RE-12 |
| 11 | "Retirar na loja" antigo | **também esconde o endereço até o pagamento aprovado** (muda `PickupProvider` e a página do pedido; entra no PR B) |

**Decisões adicionais do dono (01/11, nas palavras dele — "funcionalidade à parte, código como prova, link do app em destaque"):**

| # | Tema | Decisão |
|---|---|---|
| 12 | Funcionalidade à parte | **Módulo próprio**, com **chave liga/desliga no painel, desligada por padrão**, que pode ser tirada sem afetar o resto da loja. **Volume baixo: sem otimização de escala agora** (§7.6) |
| 13 | Código = prova de entrega | A entrega **só se conclui com o código digitado**; ficam registrados **data/hora e quem confirmou**; o cliente vê "**Retirado em DD/MM às HH:MM, confirmado com o código**". As telas do cliente deixam **claro** que o código é a confirmação de que a Infinity entregou o produto ao motorista dele; **sem código, a peça não sai** (§2.3, §2.4, §4.3) |
| 16 | Região antes de pagar (02/11, nas palavras dele: "para a pessoa não ter a sensação de comprar e não saber aonde em SP isso fica") | Antes de pagar aparece **"Retirada na região do Jabaquara, São Paulo/SP"** (linha de apoio da opção no produto, no checkout e na revisão; o selo cita o bairro), para o cliente estimar a corrida. O **endereço completo continua só com o pagamento aprovado**. Fonte única: setting `pickup.express.region` (padrão em `config/pickup-express.ts`), editável em Frete → Retirada expressa. Reforça o RE-12: o rodapé já mostra o endereço legal quando preenchido |
| 15 | Nunca "Grátis" (02/11, nas palavras dele: "para não gerar confusão… não aparecer que é grátis") | Na retirada expressa, **nenhuma** tela, e-mail, selo ou documento diz "Grátis" ou "Frete grátis": cálculo de frete do produto, passo Entrega, resumo, revisão, pedido. No lugar do preço: **"Corrida por sua conta"**, com a linha **"Você chama e paga o Uber, 99 ou motoboy direto no app"**. Vale sobre os desenhos de `capturas-arq22`, que ainda mostram "Grátis". O R-190 não incide e um teste trava isso |
| 14 | Link do app em destaque | **Junto do código** (página do pedido pago, e-mail e mensagem pronta do WhatsApp): "depois de chamar o Uber, o 99 ou outro app, **mande o LINK DE ACOMPANHAMENTO da corrida pelo WhatsApp da loja**". O botão do WhatsApp leva o texto com o nº do pedido e um **espaço para colar o link** (§2.4) |

Consequências no plano: o item 11 amplia o PR B (o `note` do provedor antigo e o cartão de endereço na página do pedido, sem código); o item 10 reduz o RE-12 a risco cosmético.

## 11. Decisões do dono já registradas
- Etapa 1: contato cliente↔loja pelo **WhatsApp da loja**, mensagem já preenchida (nº do pedido etc.). Etapa 2: **chat próprio** dentro do site.
- A loja fica em São Paulo/SP; o dono aceitou endereço residencial público. Ideia e propaganda contra marketplace: "opção clara", "pode servir de propaganda".
- Subsídio de frete (R-190) vem antes e é independente.

## 12. Andamento da implementação (Arquiteto 21, branch `claude/arq21-retirada-expressa`, um PR só, um commit por parte)

**Parte A — base (feita, sem tela).**
- `config/pickup-express.ts`: os padrões do §10 (horário, CEPs de SP capital, 10 kg/50 cm, 60 min, R$ 1.500, 3 dias).
- `src/modules/pickup-express/model.ts` (puro): `isSpCapitalZip`, `fitsMotorcycle`, `pickupWindow` (fuso de São Paulo, feriados, "amanhã a partir das 9h"), `eligibility` (ordem: chave → segredo → CEP → itens → estoque), `pickupCode`/`codeMatches` (HMAC-SHA256, 6 dígitos, comparação em tempo constante), `canRevealPickup` (só pago/em preparo com pagamento liquidado).
- `src/modules/pickup-express/index.ts`: única porta de entrada; `pickupExpressStatus()` = chave `pickup.express.enabled` (padrão **desligada**; seed cria `false`) **e** `PICKUP_CODE_SECRET` com ≥ 32 caracteres. Sem segredo, desligada mesmo com a chave ligada (falha fechada).
- `PICKUP_CODE_SECRET` em `config/env.ts` e `.env.example` (gerado no servidor pelo Arq 19; nunca no painel). Prontidão `PICKUP_EXPRESS`: chave ligada sem segredo → BLOCKED.
- **Mudança de ordem:** o provedor de frete `pickup_express` e o registro no `shipping.service` passam da A para a **B** — a opção só pode existir no checkout junto com a tabela `pickup_handoffs` (senão um pedido nasceria sem o registro da retirada).
- Impacto: nenhum fluxo da loja muda (nada importa o módulo além da prontidão). Rollback: reverter o commit.
- Testes: `src/modules/pickup-express/__tests__/model.test.ts` (CEP, moto, elegibilidade, código, horário, revelar, isolamento do módulo).

**Parte B — checkout e pedido (feita, atrás da chave desligada; Arquiteto 25).**
- Migration `20261102090000_pickup_handoffs` (aditiva) e rollback `docs/rollback/20261102090000_pickup_handoffs.down.sql`, **ensaiado** em banco `_test` (`docs/evidence/retirada-expressa/parte-b-rollback.log`): recusa com retirada paga em aberto.
- Provedor `src/integrations/shipping/pickup-express/`, registrado no `shipping.service` mas **fora do cache de cotação** e de `shippingConfig.providers`: chave, estoque e horário valem na hora (desligar a chave some com a opção mesmo com cotação em cache). Sem os fatos do carrinho (`pickupFacts`) a opção não existe: a página do produto só ganha a linha na parte D.
- Checkout: opção no topo, regras, aviso do código, destaque do link, "Entendi" exigido também no servidor (`pickupTermsAccepted`; grava a data em `shippingSelected` e na linha); fora do horário o aviso volta colado ao "Finalizar". Item fora: diz qual e por quê.
- `placeOrder`: reconfere o estoque físico com os produtos travados (produto que aceita encomenda não passa) e cria a linha na mesma transação. Sem prazo de despacho (`dispatchDays: null`): o prazo é o da opção.
- Portão único `pickupGateReason` (§3.2): além de status e `settledPaymentId`, exige o pagamento que liquidou **ainda aprovado** (estorno parcial fecha), sem barreira de estorno/disputa, sem exceção aberta e sem cancelamento pedido. Leitura que falhou ou linha presa = fechado.
- Página do pedido (`/pedido/[id]` e, só para pedido feito COM a conta — R-87, `minha-conta`): cartão no topo. Chave desligada depois do pagamento **não tira** o código de quem já pagou (§7.4); segredo perdido = sem código.
- "Retirar na loja" antigo: endereço saiu do `note` (checkout e produto) e aparece no pedido só com o portão aberto (pedido entregue ou cancelado não mostra mais); o e-mail de aprovado aponta para a página do pedido.
- E-mail de pagamento aprovado com o destaque, sem código nem endereço. Anonimização zera `pickup_person_note`.

**Parte C — painel de entrega (feita; Arquiteto 25).**
- `collectPickup` (`src/modules/pickup-express/service.ts`): **único** caminho para "entregue". Uma transação, pedido e linha travados; relê o portão sob a trava; código certo → `delivered` com `shippedAt = deliveredAt = agora`, quem e quando, sem envio de mentira; errado → conta (5 bloqueiam), auditoria sem o texto digitado; repetido → "já entregue", sem efeito. Bloqueios e segredo perdido não gastam tentativa.
- `changeOrderStatus` (enviado/entregue) e `registerShipment` recusam pedido expresso ("use Conferir código e entregar"); "Em preparação" continua pelo caminho comum (`markPickupReady`). `orderTransitions` não mudou.
- `resetPickupCode` com 2FA (`order.pickup_code_reset`): versão + 1, zera e desbloqueia. Valor alto (acima de R$ 1.500) exige marcar "confirmei com o cliente", gravado. Conferência isenta de 2FA, com o motivo no catálogo (a prova é o código; 5 tentativas por pedido e limite por usuário).
- Painel: bloco "Entrega ao motorista" no topo do pedido (nunca mostra o código; esconde Expedição e Situação), próxima ação aponta para ele, faixa "⚡ N retiradas" + filtro `?retirada=expressa` em `/admin/pedidos`, aviso de venda "⚡ Retirada expressa nº N — cliente pode chegar …". Cliente vê "Retirado em DD/MM às HH:MM, confirmado com o código" (página e e-mail) e o botão "Não reconheço esta retirada" (abre o WhatsApp).
- Testes: `tests/db/pickup-express-checkout.test.ts` (24) e `tests/db/pickup-express-collect.test.ts` (23), inclusive duas abas, tentativas simultâneas e cancelamento na corrida; logs em `docs/evidence/retirada-expressa/`.

**Parte D — vitrine (feita, atrás da chave; Arquiteto 25).** Faixa acima do cabeçalho (fora do checkout), bloco "Painel parado?" com 3 passos na home, selo na página do produto (só nas opções em estoque que cabem em moto), linha "Retirada expressa" na estimativa de frete do produto e conferência por CEP no carrinho (usa a mesma cotação do checkout e diz qual item ficou de fora). **O comparativo com marketplace NÃO entrou:** a decisão 7 exige que o dono confirme os fatos antes de publicar. Com a chave desligada, nada disso aparece (`pickupExpressPublic`).

**Parte E — configuração (feita; o resto de "ligar" é operação).** Em Frete → "Retirada expressa": liga/desliga, instruções de chegada e dias fechados (feriados), com o código do aplicativo e painel de impacto (`shipping.pickup_express`); avisa se falta o segredo ou o endereço. Feriado vale na opção, no cartão do pedido e no aviso de venda. Passo a passo no Manual do dono. **Falta para ligar:** gerar `PICKUP_CODE_SECRET` no servidor (Arquiteto 19), conferir os intervalos de CEP e fazer a compra-teste real com Pix.

**Combinado que ficou para depois (a chave segue desligada; nada disso impede ligar, salvo decisão do dono):**
- Horário de funcionamento, prazo e limites editáveis no painel: seguem os padrões aprovados (§10) em `config/pickup-express.ts`; mudar pede deploy.
- Campo "Quem vai retirar" (a coluna e a limpeza LGPD existem; falta o formulário e a exportação "meus dados").
- "Não reconheço" hoje só abre o WhatsApp: não marca o pedido para atenção. Contador no menu e item na central de atenção (§4.1) e destaque de pedido parado no painel: só a faixa da lista por enquanto. Texto "como devolver" de pedido retirado (RE-10).

**Falta:** revisão independente (A+B+C+D+E), "sim" visual do dono, segredo no servidor e a compra-teste real.
