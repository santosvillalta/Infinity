# CP-06 — preferência recusada com HTTP 400 na compra-teste real (25/10/2026)

> [Índice da documentação](../README.md) › **Pagamentos**

## O que aconteceu
Na compra 1 da homologação real (R-06, Trilha B no servidor de produção fechado, guia
[`GUIA_MERCADO_PAGO_PRODUCAO.md`](../07-lancamento/GUIA_MERCADO_PAGO_PRODUCAO.md) §7), às 11:18:05, a loja abriu a sessão do
Checkout Pro do pedido nº 1 (R$ 2,00, retirada). O `POST /checkout/preferences` voltou **HTTP 400**.

A sessão ficou `unknown`, sem preferência e sem link, como o código manda (resposta HTTP nunca prova "nada criado").
**Nenhum dinheiro saiu.** O dono viu "Estamos confirmando o pagamento" e não foi levado ao Mercado Pago. O técnico desligou a
homologação às 11:20.

O adapter não gravava o corpo do erro, então a causa exata não ficou registrada.

## Causa mais provável
Era o cenário previsto no CP-06 do roteiro ([`HOMOLOGACAO_R06.md`](HOMOLOGACAO_R06.md) §11.3): *"se a criação der 400: PARAR a
rodada… voltar a `["ticket"]` só por mudança de código revisada"*.
- A lista longa `excluded_payment_types = [ticket, debit_card, prepaid_card, account_money]` entrou com a A-3 (`cc0bee1`), **depois**
  da homologação local, e nunca foi testada contra o Mercado Pago.
- As datas (`expiration_date_from/to`, `date_of_expiration`) já estavam no código que criou preferências com sucesso na homologação
  local (`60fe798`, antes de `0aa479d`).
- **Outras hipóteses, sem descartar** (revisão do PR): depois da homologação local mudaram também o valor de
  `expiration_date_from` (agora = abertura da sessão, `30dbafb`/`eab562e`) e as `back_urls`/`auto_return` (só com HTTPS, agora com o
  domínio real); e foi a 1ª vez com a conta de PRODUÇÃO, que pode ter validações próprias. Por isso o motivo do 400 passa a ser
  gravado: se a próxima tentativa der 400 de novo, ele diz qual campo.

## O que muda (este PR)
1. **Erro do MP gravado limpo:** `providerErrorDetail` (`mercadopago-gateway.ts`) lê o corpo de uma recusa e guarda só `error`,
   `message` (até 200 caracteres) e até 5 `cause` (código e descrição, até 120).
   - Primeiro, caracteres de controle viram espaço e os de largura zero e de direção (bidi, inclusive os isolados U+2066–2069 e o
     U+061C) e a metade de caractere (surrogate solto) são removidos — **antes** dos filtros, para que `123<controle>456…` não
     escape do filtro de número.
   - Depois viram marcadores: e-mail; número com 6 ou mais dígitos, com ponto, traço, barra, espaço ou parênteses (CPF, cartão,
     telefone, id); token (`APP_USR-`/`TEST-` em qualquer caixa, `Bearer …`, e qualquer `…token`/`…key`/`…secret` seguido de `=` ou
     `:` — `access_token=`, `client_secret=`, `api_key=`, `refresh_token=`, `token: X`, `"token":"X"`); usuário e senha numa URL;
     a query de URL. Em `error` e nos códigos das causas, um "código" que é número longo é descartado (códigos reais são curtos).
   - **Não** reconhece nome nem endereço por extenso. O que vai ao MP na preferência é só o e-mail (que é limpo), o título fixo, a
     referência e a URL de retorno; então o eco possível é pequeno.
   - **Limites conhecidos** (revisão do PR, aceitos): número com separador de 3 ou mais caracteres (`123 - 456 - 789`), com
     vírgula, em dígitos de largura total, ou cortado no meio pela janela de 2.000 caracteres pode escapar do filtro. Todos exigem
     um eco anômalo do MP.
   - Custo limitado (V-52): o corpo do erro é lido pelo `res.text()` (dentro do tempo máximo da chamada); acima de 64 KB ele **não
     é interpretado** (`null`); cada texto é filtrado numa janela de 2.000 caracteres; o filtro de e-mail tem tamanho máximo.
     Corte final por caractere (nunca metade de um emoji).
   - Corpo ilegível ou fora do formato dá `null`. O corpo cru nunca é guardado.
   - O mesmo resumo, já limpo, aparece também no log do servidor quando um erro desses chega sem tratamento a um `console.error`
     (ações do painel e jobs da cobrança direta/estorno). A cobrança direta e o estorno não o gravam em lugar nenhum.
   - O resumo vai no `GatewayCallError.detail` e, na criação da preferência, na auditoria `checkout_session.create.unknown`
     (`providerError`).
   - **Não muda nenhuma decisão:** o estado continua `unknown`, sem retry; a classificação HTTP é a mesma.
2. **`excludedPaymentTypes = ["ticket"]`** (`config/checkout-pro.ts`). Se o MP mostrar saldo, débito, pré-pago ou Linha de Crédito
   (Mercado Crédito), a cobrança fica
   **retida** (`held_method`, K8): não paga o pedido, aparece no painel e a devolução é feita **à mão** no painel do MP. Na
   compra-teste o dono **não usa** esses meios.
   - **Decisão do dono (26/10/2026):** "só pix e cartão de crédito por enquanto". O objetivo continua ser a página do MP mostrar
     só Pix e cartão de crédito: com o motivo do 400 gravado (item 1), a próxima compra-teste revela a causa e a lista de exclusões
     volta a crescer só até o mínimo que o MP aceita, por código revisado. Enquanto débito, saldo ou pré-pago puderem aparecer, a
     etapa de pagamento da loja avisa "Aceitamos Pix e cartão de crédito." (PR próprio, com o "sim" do dono) e esses pagamentos
     seguem retidos (R-50).
   - **Atualização (26/10/2026, CP-07):** depois da compra-teste real (pedido nº 2), o dono escolheu aceitar também saldo do
     Mercado Pago e cartão de débito. Só pré-pago e Linha de Crédito seguem retidos. Ver [`CP07_SALDO_E_DEBITO.md`](CP07_SALDO_E_DEBITO.md).
3. Não toca K1/K6, estados, travas, estoque nem a cobrança direta. A cobrança direta usa o mesmo `mercadoPagoRequest` e passa a
   carregar o mesmo resumo no erro, sem efeito.

## Cenários de falha
| Cenário | O que acontece |
|---|---|
| Resposta perdida, timeout ou 5xx na criação | igual a antes: `unknown`, descoberta por referência, sem segundo POST |
| 400 de novo (outra causa) | `unknown`, mas agora com o motivo na auditoria. **Parar a rodada** e ler o motivo antes de tentar de novo |
| Corpo do erro com dado pessoal | trocado por marcador antes de gravar; testes com e-mail, CPF com e sem pontuação e token |
| Corpo enorme ou malicioso | cortado (200/120 caracteres, 5 causas); controle e quebra de linha removidos |
| Cliente paga com saldo, débito, pré-pago ou Linha de Crédito | `held_method`: o pedido não fica pago, pendência visível, devolução pelo painel do MP (K8; igual a antes para qualquer meio fora da lista) |
| Duplicidade, clique duplo, concorrência | inalterados (mesma sessão, R-89) |

## O que acontece com o pedido nº 1
- A sessão fica `unknown`. A conciliação só **consulta** por referência: backoff até 60 min, a cada 6 h depois de 30 tentativas, e a
  descoberta para aos 85 dias. Nunca vira `failed`.
- O pedido fica "aguardando pagamento" e **não pode ser cancelado** enquanto a sessão for `unknown` (R-90).
- A reserva venceu às 11:48 e a unidade voltou ao estoque.
- O lembrete de pagamento **não** sai (sessão sem link).
- A anonimização/exclusão de dados do comprador desse pedido fica **bloqueada** enquanto a sessão estiver `unknown`
  (`privacy-anonymize.service.ts`, `sessionBlocks`) — o comprador é o próprio dono.
- A prontidão mostra `CHECKOUT_PRO_PENDING` como **WARNING** de forma permanente.
- Não existe hoje como encerrar uma sessão cuja criação o MP recusou com 4xx: **R-156** no `RISK_REGISTER`, com duas opções de
  correção para o dono decidir depois do lançamento. O pedido fica como **registro de teste**.

## Volta (rollback)
Reverter o commit. O adapter volta a não guardar o motivo e a preferência volta a pedir a lista longa, que deu 400. Não há
migration nem dado novo: só a chave `providerError` a mais no JSON de auditoria das sessões criadas depois.

## Próxima compra-teste
Depois do merge e da atualização do servidor (autorização escrita do dono):
1. O dono liga a homologação e repete a compra 1 (Pix R$ 2,00).
2. Se der 400 de novo: **parar**. O técnico lê a auditoria (`checkout_session.create.unknown` → `providerError`), só leitura, e
   corrige por código revisado.
3. Os pedidos de teste que ficarem `unknown` continuam como registro (ver acima).
