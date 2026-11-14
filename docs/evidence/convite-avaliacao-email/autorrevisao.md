# Autorrevisão (Arquiteto 39, 13/11/2026) — convite para avaliar por e-mail (R-218)

> Feita pelo autor com as skills `infinity-reviewer` e `infinity-security-review`. **Não substitui** a revisão independente exigida pelo `CLAUDE.md` (item 4):
> outra sessão ou agente, nunca o autor. Serve para a revisora saber onde olhar primeiro.

## Onde a revisão independente deve olhar primeiro
1. **Porta nova de acesso** — `review-invite-token.ts` e `createReviewByInvite` (`review-invites.service.ts`): token HMAC (pedido+produto+validade), uso único na tabela
   `product_review_invite_uses` (chave primária), tudo relido do banco (pedido, produto no pedido, elegibilidade) no uso. O que o token dá: UMA avaliação de UM produto de UM
   pedido elegível. Não abre pedido, endereço, conta, sessão.
2. **Teste de proteção atualizado de propósito**: `order-access-callers.test.ts` lista quem usa `accessGrantMac`/`serverSecret`; `review-invite-token.ts` entrou na lista
   (rótulos `review-invite|`, `review-optout|`, `review-optout-email|` — nunca colidem com `order|`/`quote|`).
3. **Disparo em massa**: `sendReviewInvites` — interruptor próprio + `since` + teto + `event_key`; e `planInviteEmail` relê tudo na hora do envio.
4. **R-87 não foi revertido**: avaliar PELA CONTA continua exigindo pedido da conta (`proofOfPurchase` intacto, teste "o fluxo da conta NÃO mudou"). O link do e-mail é um
   segundo caminho, com a prova da posse do e-mail do pedido. Consequência registrada no doc §2/§6: a avaliação de quem comprou sem conta fica ligada ao cadastro do pedido.
5. **Refatoração em `reviews.service.ts`**: `createReview` foi dividido em `startNewReview` + `finishNewReview` (o mesmo código, agora reaproveitado pelo link). O convite antigo
   saiu de lá (`sendReviewInvites` agora em `review-invites.service.ts`). Os 69 testes de avaliações (22+ antigos) passam.

## Cabeça de atacante (infinity-security-review §2)
| Pergunta | Resposta (fato + teste) |
|---|---|
| Forjar/adulterar o token | MAC por HMAC-SHA256 com o segredo do servidor, comparação em tempo constante; qualquer byte trocado → inválido (`review-invite-token.test.ts`, `review-invites.test.ts` "adulterado"). |
| Token de outro pedido/produto | O par pedido+produto está dentro da assinatura; produto fora do pedido → "indisponível" (teste "de OUTRO pedido"). |
| Reusar o link | Uso único por PK; depois de apagar a avaliação o link continua gasto; corrida de duas abas → uma só (testes). |
| Link vencido | 30 dias; teto de validade também no verificador (forjado com prazo longo não vale). |
| Oráculo de e-mail/conta | Nenhuma entrada de e-mail; descadastro só resolve o e-mail pelo pedido assinado; respostas iguais por estado; token válido só sai do nosso e-mail. |
| Encaminhar o e-mail | Quem tem o link faz UMA avaliação (mesma confiança do código por e-mail). Aceito, doc §6. |
| Spam/abuso | Só quem tem pedido entregue e elegível recebe; 1 por pedido; teto por rodada; descadastro; o dono liga e desliga. |
| Disparo em massa ao ligar | `since` = hora de ligar; pedidos anteriores (com ou sem conta) nunca entram (testes "pedidos ANTIGOS"). |
| Dado pessoal | E-mail só vai a quem já recebe e-mails do pedido; auditoria sem e-mail/texto; descadastro guarda só HMAC; a página só mostra produto e nº do pedido. |
| Segredo no log/URL | O token vai na URL (como todo link de e-mail); cabeçalho `Referrer-Policy: strict-origin-when-cross-origin` e a página não tem link externo; a análise de estatística não grava o caminho. |
| XSS/injeção | Tudo do e-mail escapado pelo layout; link só do próprio site; nome do produto escapado; testes do layout (botão de fora é descartado). |
| Moderação | Mesmo `text-guard` e mesmos limites da avaliação pela conta (teste de telefone no texto). |

## Dinheiro / pedido / estoque
Nada é escrito em pedido, pagamento, estorno ou estoque; o convite só lê. Estado desconhecido de estorno (`unknown`, `processing`, `manual_pending`, `succeeded`) **bloqueia** o convite
(lado seguro); devolução/cancelamento em qualquer situação menos "recusada" bloqueia.

## Achados da autorrevisão (todos tratados)
- **Corrigido:** teste de proteção do R-71 falhou ao entrar um novo uso de `accessGrantMac` → lista atualizada de propósito (item 2).
- **Corrigido:** o texto da política prometia apagar a marca do descadastro sob pedido, o que o sistema não faz sem rotina → frase retirada.
- **Registrado (residual):** `AUTH_SECRET` trocado invalida os descadastros (desligar o interruptor antes) — R-218 e doc §6.
- **Registrado (residual):** quem comprou sem conta não edita nem apaga pelo link; pede ao Atendimento.
- **Observação:** o rodapé do e-mail "texto ocultado" passou a usar o nome da loja do banco (antes `storeDefaults.name`), igual ao do convite; mesmo valor no padrão.
- **Observação para o dono:** a Política de Privacidade precisa do texto novo ANTES de ligar (arquivo pronto em `coordenacao/politicas/pronto-para-colar/privacidade-convite-avaliacao.txt`).
