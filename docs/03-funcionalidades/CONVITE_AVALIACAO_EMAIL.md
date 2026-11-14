# Convite para avaliar por e-mail (quem comprou — com ou sem conta)

> [Índice da documentação](../README.md) › **Funcionalidades**

> **Estado: IMPLEMENTADO neste PR, tudo DESLIGADO.** Autor: Arquiteto 39, 12/11/2026, base `main` = `ef831698`.
> Pedido do dono (12/11): "quero que as pessoas que compram um produto recebam um email pedindo para escrever uma avaliação".
> Este é o **documento de impacto e rollback escrito antes de implementar** (CLAUDE.md, "Segurança e dinheiro vêm antes de prazo", item 3).
> Risco: **R-218** (reserva pedida à coordenação; o número final é o que constar no `RISK_REGISTER.md`).
> Faz parte de [`PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md`](PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md) §3.3 (convite D-7).

## 1. O que já existia (e foi ESTENDIDO, não duplicado)

- Job `review-invites` (a cada hora) → `sendReviewInvites` em `reviews.service.ts`: um e-mail por pedido (`event_key` `review.invite:<pedido>`),
  7 dias depois da entrega (`knownDeliveryAt`), **só pedido feito COM conta**, só com as avaliações ligadas, olhando entregas de 7 a 30 dias atrás.
- E-mail `review_invite` (`review-notices.ts`): "Como foi sua compra?", um botão para `/minha-conta/avaliacoes`.
- Fila de e-mails (`notification_deliveries`, outbox com `event_key` único e claim atômico) e `loadEmailBrand()` (nome da loja de "Dados da empresa").
- Avaliações (PR 3): publica na hora, texto passa pelo `text-guard`, a equipe só oculta o TEXTO com motivo; "Compra verificada" = avaliação com `order_id` + `delivered_at`.

Lacunas que o pedido do dono fecha: (1) quem comprou **sem conta** (R-87) nunca recebia convite nem podia avaliar; (2) ligar as avaliações já
disparava convites para as entregas dos últimos 30 dias, sem interruptor próprio; (3) só o pedido `cancelled` era barrado (estornado, em devolução, não
pago, devolução aprovada passavam); (4) o e-mail não mostrava os produtos; (5) não havia descadastro; (6) sem data de entrega o pedido nunca era convidado.

## 2. Decisões (do pedido da coordenação, "decisões padrão")

| # | Decisão | Como fica |
|---|---|---|
| 1 | **Quando** | 1 e-mail por pedido, **7 dias depois da entrega** (`knownDeliveryAt`; retirada na loja = hora da retirada, que já grava `deliveredAt`). Sem data de entrega conhecida: **10 dias depois do envio** (`shippedAt`/postagem). Nunca: pedido cancelado, estornado, com devolução/cancelamento em andamento ou concluído, com estorno em andamento, ou não pago. Sem lembrete. Janela: o convite só sai até 30 dias depois do dia marcado. |
| 2 | **Conteúdo** | Lista os produtos do pedido (até 8; os já avaliados e os fora do ar não entram); um botão **Avaliar** por produto que abre `/avaliar/<token>` já no produto. Nome da loja = Dados da empresa (`loadEmailBrand().name`). Não promete "entregue" quando só se sabe do envio. Nunca leva texto de avaliação (R-120). |
| 3 | **Quem compra sem conta** | Link com **token assinado** (HMAC, `config`/segredo do servidor): `pedido . produto . validade . assinatura`, vence em **30 dias**, **uso único por pedido+produto** (tabela `product_review_invite_uses` com chave primária `(order_id, product_id)`, gravada na mesma transação da avaliação). Vale para todo pedido, com ou sem conta: a posse do e-mail do pedido é a prova. Avaliação com `order_id` e `delivered_at` = "Compra verificada". Token inválido/adulterado → fluxo normal de login (`/minha-conta/avaliacoes`). |
| 4 | **LGPD** | Link **"Não quero receber pedidos de avaliação"** em todo e-mail. **Abrir o link NÃO descadastra** (r230 M-1): o GET só mostra a página "Não quer mais receber pedidos de avaliação?" com o botão "Não quero mais receber"; quem grava é o POST do botão (server action) ou o 1 clique do próprio programa de e-mail (`List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, RFC 8058, rota `POST /api/avaliar/descadastro/<token>`; o GET dessa rota só redireciona para a página). Scanner e prévia de link não descadastram. Guarda só o **SHA-256** do e-mail normalizado (`review_invite_optouts`), **sem segredo** (r230 M-2), nunca o e-mail; linhas do formato antigo (HMAC, do #230) ainda são lidas. Vale para TODO envio futuro, com ou sem conta. Texto para a Política de Privacidade em `coordenacao/politicas/pronto-para-colar/`. |
| 5 | **Interruptor** | Tudo DESLIGADO. Envia só com `storefront.product_reviews` ligado **e** `storefront.review_invites` ligado (Painel → Avaliações). Ao ligar grava `storefront.review_invites_since` = agora: só pedidos cuja entrega (ou envio, no caso sem data) é **depois** disso. Teto por rodada (`inviteBatch` = 50, do config). Idempotência: `event_key` único por pedido + claim atômico da fila. Auditoria: ligar/desligar (`setting.updated`) e cada convite enfileirado (`review_invite.queued`) e cada descadastro (`review_invite.optout`). |
| 6 | **Moderação** | A avaliação feita pelo link é a mesma linha `product_reviews`: publica na hora, mesmo `text-guard`, mesma moderação e mesmos limites. |

Consequência importante: a avaliação de quem comprou sem conta fica ligada ao `customer_id` do pedido (o cadastro "visitante" que o checkout cria) —
assim os limites por cliente, o "uma por pessoa por produto", a exclusão (anonimização) continuam valendo sem código novo. **Exceção (r230 B-1):** a cópia dos dados de um cadastro VISITANTE (`restricted`) não traz essa avaliação (`avaliacoes` sai vazio, regra do R-87/R-104); a avaliação é pública e a anonimização a cobre. Incluir no export do visitante as avaliações com linha em `product_review_invite_uses` fica para um PR próprio.
Quem comprou sem conta **não edita nem apaga** pelo link (uso único); para mudar ou apagar, pede ao Atendimento (ou, se criar conta com o mesmo e-mail
confirmado, a vê em "Avaliações").

## 3. Impacto

- **Código:** `review-invites.service.ts` (job, e-mail, avaliar por link, descadastro), `reviews.service.ts` (`startNewReview`/`finishNewReview`, reaproveitados pelo link), `review-notices.ts` (e-mail), novos `review-invite-model.ts`
  (regras puras), `review-invite-token.ts` (token), `email-layout.ts` (botão por item — opcional, os outros e-mails não mudam), páginas
  `/avaliar/[token]` e `/avaliar/nao-quero/[token]`, painel Avaliações (interruptor e contadores), `config/product-feedback.ts`.
- **Banco (migration aditiva `20261112130000_review_invites`):** 2 tabelas novas, sem coluna nova em tabela existente.
  `review_invite_optouts(email_hash PK, created_at)` e `product_review_invite_uses(order_id, product_id PK, review_id, used_at)`.
- **Dinheiro, estoque, pedido, pagamento, estorno:** nenhum é lido para escrever; o convite só **lê** o pedido. Não muda status.
- **Acesso:** abre uma porta nova (avaliar por link). O que ela dá: criar UMA avaliação de um produto de um pedido entregue, nada mais. Não abre pedido,
  endereço, dados do cliente, nem a conta.
- **Dado pessoal:** e-mail para o destinatário que já recebe e-mails do pedido; tabela de descadastro só com o SHA-256 do e-mail.
- **Servidor:** nada é implantado sem autorização escrita do dono ao Arquiteto 35. Tudo nasce desligado.

## 4. Cenários de falha (cada um tem teste — `tests/db/review-invites.test.ts`, `src/modules/product-feedback/__tests__/review-invite-*.test.ts`)

| Cenário | Comportamento |
|---|---|
| Resposta perdida / job roda 2× / dois workers | `event_key` único + `createMany skipDuplicates` + claim atômico: nunca 2 e-mails por pedido. |
| Clique duplo no "Publicar" | mesma `createKey` devolve a mesma avaliação; a tabela de uso (PK) barra a segunda mesmo com chave nova. |
| Token vencido, adulterado (qualquer byte), de outro pedido, de produto que não está no pedido | recusado; vencido/adulterado cai no login; nada é criado. |
| Token reusado depois de a avaliação ser apagada | recusado (a linha de uso fica). |
| Pedido cancelado/estornado/em devolução/não pago **depois** do enfileiramento | o e-mail é montado na hora do envio, relendo o pedido: vira "não enviado" (`entity_missing`). O link também deixa de valer. |
| Provedor de e-mail fora | a fila tenta de novo (como os outros e-mails); nunca marca como enviado. |
| Interruptor desligado entre enfileirar e enviar | não envia (checado de novo no envio). |
| Dono liga o interruptor com pedidos antigos | só entram entregas posteriores a `since`; pedidos antigos nunca recebem. |
| Descadastro: link adulterado / de pedido inexistente | nada gravado; a página diz "este link não é válido" (não há campo de e-mail: nada revela se um e-mail existe — o link só vale com a assinatura do servidor). |
| Descadastro depois do enfileirar, antes do envio | o envio relê e não manda. |
| Acesso de outra pessoa | o token traz o pedido+produto assinados; sem a assinatura nada abre. O link encaminhado vale 1 vez, 1 produto, 30 dias (mesma confiança do link de "esqueci a senha" por e-mail). |
| Rastreio: scanner de e-mail abre os links | "Avaliar" só abre a tela (não grava) e o descadastro também só mostra a página de confirmação (r230 M-1): só o POST do botão, ou o `List-Unsubscribe-Post`, grava. |

## 5. Rollback

1. Desligar o interruptor `storefront.review_invites` no painel (some o envio na hora; sem deploy). Os links já enviados continuam válidos até
   vencer (30 dias), enquanto as avaliações estiverem ligadas; desligar as avaliações os fecha também.
2. Reverter o código (`git revert` do merge + deploy). **Atenção:** o convite antigo (D-7) volta a existir e **não conhece o descadastro**; por
   isso, antes de reverter o código, deixe as avaliações desligadas (ou o convite antigo voltará a escrever para quem pediu para sair).
3. Se quiser tirar as tabelas: `docs/rollback/20261112130000_review_invites.down.sql` (aditiva: só derruba as duas tabelas). A lista de descadastro
   **se perde**; as avaliações já criadas por link continuam (são linhas de `product_reviews`). Ensaiado em banco `_test` descartável:
   `docs/evidence/convite-avaliacao-email/rollback.log`.

## 6. Residuais aceitos / observações

- Trocar o `AUTH_SECRET` **não** reinscreve mais ninguém (r230 M-2: o descadastro é o SHA-256 do e-mail, sem segredo). O que a troca faz: os **links** de avaliar e de descadastro dos e-mails já enviados (assinados com a chave) passam a dar "link não é válido" (R-77: sem chave anterior). Só se o convite já esteve ligado ANTES do r230 M-2, as linhas do formato antigo (HMAC) deixam de casar: nesse caso desligue o interruptor antes de trocar a chave (linha no `PLANO_DE_EMERGENCIA.md` §3.4).
- **Entrega registrada depois de ligar (r230 B-4):** a regra olha a data da entrega, não a do pedido. Um pedido enviado ANTES de o dono ligar cuja entrega a equipe confirmar (ou o rastreio registrar) DEPOIS de ligar entra no convite. Para não convidar entregas antigas confirmadas em lote, confirme-as com o interruptor desligado.
- **Apagar a avaliação (r230 B-2):** quem avaliou pelo link não edita nem apaga sozinho, e a equipe também não tem ação para apagar UMA avaliação (só ocultar o texto, com motivo da lista). O texto da tela manda pedir pelo Atendimento **a exclusão dos dados** (anonimização, `ops:privacy-anonymize`). Ação de equipe "remover a pedido do autor" fica para um PR próprio. Pedido feito sem conta abre a tela com "Cliente da Infinity" já marcado (o nome do cadastro pode ser de outra pessoa — R-87/R-104).
- Quem encaminha o e-mail dá a outra pessoa o direito de fazer UMA avaliação daquele produto; o nome mostrado vem do cadastro do pedido (ou "Cliente da
  Infinity") e a moderação de texto é a mesma. Aceito (mesma confiança do código por e-mail).
- Pedido de comprador sem conta com e-mail de uma conta existente: a avaliação cai na conta dona desse e-mail (mesmo cadastro). Aceito: a posse da caixa
  de e-mail é a mesma prova que a conta exigiu.
- `delivered_at` da avaliação, no caso sem data de entrega, é a data estimada (envio + 10 dias): a avaliação continua "Compra verificada" (o pedido foi
  pago e enviado).
- Sem cabeçalho `List-Unsubscribe`: o adaptador de e-mail não aceita cabeçalhos extras hoje; o link no corpo basta (volume pequeno).
