# R-87 — pedido feito sem entrar na conta: a conta nunca muda, e quem comprou pede cancelamento, troca e devolução pelo site

> [Índice da documentação](../README.md) › **Segurança**

> Achado A1 da revisão do sistema inteiro (`main` `a401ea6`, 10/10/2026). Decisões do dono (10 e 11/10/2026, pela
> coordenação), ordem 7 da fila. Branch `claude/r87-guest-orders`. Escrito ANTES da implementação (regra do `CLAUDE.md`: toca
> checkout, pedido, acesso e dados pessoais).

## Problema
1. **Checkout sem login com o e-mail de uma conta confirmada altera a conta:** sobrescreve nome, telefone e documento (sem
   auditoria), salva o endereço de quem comprou como padrão e liga o carrinho de quem comprou à conta. O pedido aparece em
   "Minha conta" da dona do e-mail com destinatário, endereço e observação de quem comprou, e ela passa no controle de "Pagar".
   O mesmo vale para o pedido de orçamento: o pedido de orçamento é público (sem sessão), e a conversão também altera o
   cliente ligado ao e-mail. Variante acidental: e-mail digitado errado expõe o endereço de quem errou.
2. **Quem comprou sem conta não consegue desistir pelo site:** hoje a página do pedido diz "cancelamento ou devolução são
   solicitados pela conta". A lei exige:
   - o direito de arrependimento em 7 dias, sem justificativa (CDC art. 49);
   - o exercício "pela mesma ferramenta utilizada para a contratação" (Decreto 7.962/2013, art. 5º §1º);
   - a confirmação imediata do recebimento da manifestação (§4º).

## Decisões do dono
- **A:** marcar todos os pedidos feitos sem conta. Pedidos antigos sem registro claro também ficam marcados ("sim").
- **A conta nunca é alterada** por um pedido feito sem entrar nela. Os dados ficam só no pedido.
- **B revisada:** na conta, o pedido marcado aparece SEM endereço, observação, nota fiscal e botão Pagar. Os botões de
  cancelamento, troca e devolução CONTINUAM.
- **NOVO (lei):** quem comprou sem conta pede cancelamento (arrependimento), troca e devolução PELO SITE, sem conta, a
  partir de duas portas:
  - a permissão assinada do pedido (R-71: o navegador que comprou);
  - a consulta com código em "Meus pedidos".
  A confirmação é imediata na tela e por e-mail.
- **Troca:** entra como motivo da devolução ("Quero trocar o produto"), combinada na análise. Não há tipo novo ("sim").
- **Fotos de quem não tem conta:** vão pelo WhatsApp ou pelo e-mail nesta versão. Não há envio de arquivo sem conta ("sim").
- **C (resíduo aceito):** quem prova o e-mail com o código em "Meus pedidos" vê o pedido inteiro, como hoje.

### Condições legais da coordenação (não negociáveis)
- **a)** Arrependimento em 7 dias SEM justificativa obrigatória. O envio funciona sem foto e sem texto livre. O motivo é
  escolhido numa lista que tem "Desisti da compra" / "Desistência".
- **b)** Foto nunca é obrigatória, nem para quem tem conta nem para quem não tem. **Conferido:** hoje a conta também não
  exige foto. A foto é um envio separado e opcional DEPOIS da solicitação (`attachments.service.ts`). O texto livre é
  opcional e o motivo vem de uma lista fechada.
- **c)** A tela e o e-mail confirmam o recebimento e dizem o próximo passo. Sem WhatsApp configurado, o texto sobre fotos
  cita só o e-mail ou a página de Atendimento, nunca um link quebrado.
- **d)** No painel, a solicitação de arrependimento dentro dos 7 dias fica destacada para a equipe estornar (§3º). É só
  um rótulo; o estorno não é automatizado. **Atualização (R-103, decisão do dono de 11/10, F = opção 2):** cancelamento,
  "estornar logo"; devolução, "estornar quando o produto voltar" (ver seção 7).

## Desenho
### 1. Marca no pedido (migration `20261028130000_orders_placed_without_account`)
- Coluna nova: `orders.placed_without_account boolean NOT NULL DEFAULT true` (padrão MARCADO, lado seguro — revisão do PR #38,
  M-5: pedido criado por código antigo na janela do deploy, ou por caminho futuro que esqueça o campo, nasce "sem conta").
- Checkout: fica `true` quando o pedido nasce sem sessão de cliente.
- Pedido de orçamento: SEMPRE `true`, porque o pedido de orçamento é público e o cliente é ligado pelo e-mail.
- **Pedidos antigos:** ficam `true` (padrão), exceto os que têm a auditoria `order.placed` com `actor_type = 'customer'` (prova
  de sessão) e não são de orçamento. Na dúvida, ficam marcados. A loja ainda não vendeu, então isso só afeta dados de teste.
- Rollback: `docs/rollback/20261028130000_orders_placed_without_account.down.sql` (`DROP COLUMN`), sem efeito em outros
  dados.

### 2. A conta nunca é alterada (checkout e conversão de orçamento)
Sem sessão, o checkout e a conversão de orçamento:
- **não atualizam** cliente existente: nome, telefone e documento ficam como estão. Os dados de quem comprou vão para o
  `customer_snapshot` e o `shipping_address` do pedido, como hoje;
- **não gravam** endereço no cadastro (`addresses`);
- **não ligam** o carrinho ao cliente (`carts.customer_id` continua vazio).
Se não existe cliente com o e-mail, o cliente "visitante" é criado como hoje. Com sessão, nada muda.

### 3. Acesso público ao pedido (`canAccessOrder`, fonte única)
A sessão da conta só abre `/pedido/[id]` (e pagar, verificar, retorno do Mercado Pago) para pedido NÃO marcado. Pedido
marcado exige a permissão assinada do pedido (R-71). Quem comprou paga pelo navegador da compra ou pela consulta com código.
A dona da conta vê o pedido em "Minha conta", com as restrições da parte B.

### 4. "Minha conta" (parte B revisada)
Para pedido marcado, o servidor NÃO manda endereço, observação nem documentos fiscais. O download de documento desse pedido
responde 404. A tela mostra o aviso "Pedido feito sem entrar na conta" e não mostra "Ver e pagar". Pós-venda,
acompanhamento e rastreio continuam.
- Revisão do PR #38 (M-1): no pedido marcado aguardando pagamento, a conta mostra "Pagar este pedido", que NÃO paga pela
  sessão — leva a "Meus pedidos" com o número preenchido; o pagamento abre só depois da consulta com o código enviado ao
  e-mail da compra (permissão do pedido). A decisão B do dono dizia "sem botão Pagar": mostrar este rótulo ao dono na
  aprovação visual (alternativa sugerida pela revisão: "Pagar com o código do e-mail").

### 5. Pós-venda de quem comprou sem conta (NOVO)
- Na página do pedido, quem tem a permissão do pedido vê o mesmo formulário da conta (tipo, motivo da lista, texto
  opcional) e o andamento das solicitações do pedido.
- O serviço é o mesmo `createAfterSalesRequest`:
  - mesma regra de quando pode pedir;
  - 1 solicitação ativa por pedido e tipo (clique duplo reencontra a mesma);
  - pedido travado (`FOR UPDATE`);
  - mesmo limite por cliente;
  - auditoria `after_sales.created` com `via: "order_link"`.
- O cliente da solicitação é o do pedido. Nada é cancelado nem estornado sozinho: a equipe analisa, como hoje.
- Troca: motivo novo da devolução, `exchange` → "Quero trocar o produto".

### 6. Confirmação (tela e e-mail) — condição (c)
- **Tela:** "Solicitação recebida." mais o próximo passo:
  - cancelamento: "nossa equipe analisa e responde por e-mail";
  - devolução: "não envie o produto antes das instruções por e-mail".
  Para devolução, as fotos vão "pelo WhatsApp ou pelo e-mail" quando houver WhatsApp, ou "pelo e-mail (ou pela página de
  Atendimento)" quando não houver.
- **E-mail "solicitação recebida":** o mesmo próximo passo e o link para acompanhar:
  - conta: `/minha-conta/pedidos/N`, só se o cliente tem senha e o pedido não é marcado;
  - quem comprou sem conta: `/meus-pedidos`, com o número do pedido e um código.

### 7. Painel — condição (d)
Selo **"Arrependimento (7 dias) — estornar logo"** na lista e no detalhe do pós-venda quando:
- for cancelamento antes da entrega; ou
- for devolução pedida até 7 dias depois da entrega, ou sem data de entrega (lado seguro).
A regra fica numa função pura testada (`withdrawalWindow`). O estorno segue pelos fluxos existentes; no Checkout Pro, pelo
painel do Mercado Pago (A-10).

> **Atualização (R-103, decisão do dono de 11/10, F = opção 2):** na **devolução** por arrependimento o selo passa a ser
> "Arrependimento (7 dias) — estornar quando o produto voltar"; o cancelamento continua "estornar logo". Ver
> [`R-103_DESISTENCIA_A_CAMINHO.md`](../03-funcionalidades/R-103_DESISTENCIA_A_CAMINHO.md).

### 8. Textos da loja (aprovação visual)
- `checkout-flow.tsx:258` (sem cadastro): "Para pedir cancelamento, troca ou devolução, use a página do pedido neste
  navegador ou **Meus pedidos** com o número do pedido e um código enviado ao seu e-mail."
- Página do pedido: o bloco "Cancelamento ou devolução são solicitados pela conta" dá lugar ao formulário.
- Conta: aviso do pedido marcado.

## O que NÃO muda
- Valores, estoque, reserva, cobrança, estorno e estados do pedido.
- A regra de quando se pode pedir cancelamento ou devolução.
- O pós-venda da conta.
- O R-71 (permissão assinada).
- A consulta com código.
- A sessão e o cadastro.
- O checkout com sessão.

## Análise de impacto
- **Dona da conta** (pedido de outra pessoa com o e-mail dela): vê que o pedido existe e foi "feito sem entrar na conta". Não
  vê o endereço, a observação nem a nota fiscal, não paga e não tem os dados da conta alterados. Pode pedir cancelamento ou
  devolução pela conta (B revisada).
- **Quem comprou sem conta:** paga e acompanha como hoje. Agora também pede cancelamento, troca e devolução pela página do
  pedido.
- **Cliente com conta que comprou sem entrar** (esqueceu de entrar): o pedido aparece marcado na conta dele. Ele paga pelo
  navegador da compra ou pela consulta com código.
- **Equipe:** vê o selo de arrependimento e estorna logo.

## Cenários de falha (regra do dono)
- **Clique duplo / concorrência no pedido de pós-venda:** índice único parcial e `FOR UPDATE` no pedido, como na conta. O
  segundo clique reencontra a mesma solicitação.
- **Acesso de outra pessoa:**
  - sem a permissão do pedido, a solicitação é recusada como "pedido inexistente";
  - a permissão de outro pedido não serve;
  - a sessão da dona do e-mail não abre `/pedido/[id]` de pedido marcado.
- **Navegador compartilhado** (outra pessoa usa o navegador de quem comprou): a solicitação não cancela nada sozinha. O
  e-mail vai para o e-mail da compra e a auditoria registra `via: "order_link"`.
- **Muitas solicitações:** 1 ativa por pedido e tipo, mais o limite por cliente.
- **E-mail fora:** a solicitação fica gravada e a falha do e-mail fica auditada (como hoje). A tela já confirmou.
- **Corrida checkout × cadastro** (a conta nasce durante o checkout sem sessão): o checkout não atualiza o cliente
  existente. O pedido fica marcado.

## Rollback
- **Código:** reverter o PR.
- **Banco:** a coluna pode ficar (nada a lê depois da reversão) ou sair pelo SQL de rollback, sem efeito em outros dados.
- Solicitações de pós-venda feitas por quem comprou sem conta continuam válidas: são as mesmas linhas da conta.

## Testes (antes da implementação)
`tests/db/r87-guest-orders.test.ts`, falhando no código atual:
1. **Checkout sem sessão com o e-mail de uma conta confirmada:**
   - nome, telefone e documento da conta intactos;
   - nenhum endereço gravado;
   - carrinho sem cliente;
   - pedido marcado.
2. **Checkout com sessão:** pedido não marcado, comportamento atual.
3. **Conversão de orçamento:** pedido marcado; conta intacta.
4. **Acesso:**
   - a sessão da dona do e-mail não abre o pedido marcado (página, pagar, abrir o Checkout Pro); com a permissão do pedido,
     abre;
   - pedido não marcado continua abrindo pela sessão.
5. **Minha conta:**
   - o detalhe do pedido marcado vem sem endereço, observação e documentos;
   - o download do documento responde nada;
   - a elegibilidade de pós-venda continua.
6. **Pós-venda pela permissão do pedido:**
   - cria a solicitação com o cliente do pedido e auditoria `via: "order_link"`, sem foto e sem texto;
   - clique duplo devolve a mesma;
   - sem permissão ou com a permissão de outro pedido: "pedido inexistente";
   - fora da regra (pedido enviado): recusado;
   - o e-mail sai para o e-mail da compra, com o próximo passo e o link de "Meus pedidos".
7. **Troca:** o motivo `exchange` é aceito na devolução.
8. **Selo de arrependimento** (`withdrawalWindow`): todas as combinações de tipo, data de entrega e prazo.
9. **Pedidos antigos:** o SQL de preenchimento marca os sem prova de sessão e deixa os com `order.placed` de cliente.

## Revisão independente (11/10/2026, Opus 5.5, SHA `e212486`, skills de acesso e financeira)
Veredito: **CORREÇÃO OBRIGATÓRIA ANTES DE AVANÇAR** (4 MÉDIA obrigatórias; nenhum BLOQUEANTE/ALTA; pagamento, estorno e estoque
intactos). Comentário no PR #38. Destino:

| # | Sev. | Achado | Destino |
|---|---|---|---|
| M-1 | MÉDIA | quem está logado não tinha caminho para pagar pedido marcado (incl. todo pedido de orçamento): `/pedido` → `/meus-pedidos` → conta, sem "Pagar" | **corrigido**: "Meus pedidos" não redireciona quem está logado (atalho para a conta + consulta com código); `?numero=` preenche o número; a conta mostra "Pagar este pedido" no pedido marcado aguardando pagamento; o cartão do orçamento convertido leva o número |
| M-2 | MÉDIA | devolução sem conta travava depois de autorizada (e-mails e etiqueta só na conta) | **corrigido**: a página do pedido mostra a devolução (etapa, instruções, etiqueta) com a permissão do pedido; etiqueta por rota própria (`/pedido/[id]/devolucao/etiqueta/[sid]`, só devolução DESTE pedido); e-mails de devolução e estorno com a mesma regra de link (conta × "Meus pedidos") |
| M-3 | MÉDIA | página do pedido prometia a conta "com pagamento, envio e documentos" | **corrigido**: texto novo ("Acompanhe este pedido… em outro aparelho, Meus pedidos com o número e um código"); "Criar conta" só para quem não está logado; "Meus pedidos" explica a marca |
| M-4 | MÉDIA | rollback não atômico | **corrigido**: `BEGIN` + `LOCK TABLE … SHARE ROW EXCLUSIVE` antes da checagem + `COMMIT`; testado no banco de teste |
| M-5 | MÉDIA | padrão `DEFAULT false` liberava em vez de bloquear | **corrigido**: `DEFAULT true`; preenchimento invertido (desmarca só com prova de sessão e fora de orçamento); teste |
| M-6 | MÉDIA (lei, anterior) | não há como desistir pelo site entre a postagem e a entrega | **registrado: R-103** |
| M-7 | MÉDIA (dados, anterior) | a conta pode nascer com nome, telefone e CPF de quem comprou sem conta (a linha de visitante é herdada) | **registrado: R-104** |
| B | BAIXA | selo: prazo em milissegundos (perdia o 7º dia); "estornar logo" em troca e em pedido não pago | **corrigido**: dias do calendário da loja; troca fora; "estornar logo" só com pedido pago (senão "Arrependimento (7 dias)") |
| B | BAIXA | "Enviamos a confirmação" mesmo com o e-mail falhando | **corrigido**: "A confirmação vai para o e-mail da compra." |
| B | BAIXA | `customerOwnsOrder` sem a marca (código morto) | **removido** |
| B | BAIXA | teste do preenchimento sem o ramo do orçamento; sem teste do rollback | **corrigido** (ramo do orçamento; rollback atômico conferido por teste de texto e executado no banco de teste) |
| B | BAIXA | cupom de uso único consumido pela compra sem conta com o e-mail da dona; o limite de pós-venda por cliente pode ser gasto por quem usa o e-mail de outra pessoa; o pós-venda pelo cookie vale também em pedido feito com a conta (navegador compartilhado; auditoria atribui à dona) | **resíduo registrado** (abaixo) |
| B | BAIXA | conflitos com o #35 (página do pedido, checkout, notificações) | **anotado**: o #35 entra antes; resolver no merge (código, não só documentação) |

### Resíduos (BAIXA) — registrados como **R-105** no `RISK_REGISTER` (aceite do dono pendente, pela coordenação)
- Cupom de uso único: a compra sem conta com o e-mail de uma conta consome o uso do cupom dessa conta (o pedido é do cliente
  ligado ao e-mail).
- Limite de pós-venda por cliente (10/h): quem usa o e-mail de outra pessoa pode gastá-lo; a solicitação ativa por pedido e
  tipo continua única.
- Pós-venda pelo cookie também em pedido feito com a conta (o navegador da compra é a prova); a auditoria registra
  `via: order_link`.
- Etiqueta reversa pela conta: a rota `/minha-conta/devolucoes/etiqueta/[id]` não olha a marca. Hoje só existe etiqueta de
  teste, sem endereço; com provedor REAL, ela traria nome e endereço de quem comprou para a sessão da conta. **Antes de ligar
  provedor real de etiqueta reversa**, a rota da conta deve excluir o pedido marcado (a etiqueta sai pela página do pedido).
- NF-e (R-39): quem comprou sem conta não tem caminho no site para a DANFE do pedido marcado (a conta não a mostra).
- Dados antigos de TESTE que o código anterior sobrescreveu não são restaurados (a loja ainda não vendeu).

## Conferência do delta `e212486..89df803` (11/10/2026, Opus 5.5, skills de acesso e financeira)
Veredito: **CORREÇÃO OBRIGATÓRIA ANTES DE AVANÇAR, restrita ao D-1**; M-1 a M-5 aprovados; nenhum BLOQUEANTE/ALTA. Comentário
no PR #38. Destino:

| # | Sev. | Achado | Destino |
|---|---|---|---|
| D-1 | MÉDIA | o E2E `conta.spec.ts` ainda clicava em "Criar conta para acompanhar este pedido" (o M-3 trocou o texto) | **corrigido**: o teste clica em "Criar conta para os próximos pedidos" e confere que o pedido aparece MARCADO na conta ("Feito sem entrar na conta.") |
| B-1 | BAIXA | "estornar logo" decidido pelo status do pedido: pedido cancelado com pagamento tardio (`paid_on_cancelled_order`) perdia o destaque | **corrigido**: decidido pelo PAGAMENTO (aprovado ou estornado em parte), na lista e no detalhe; teste com o pagamento tardio |
| B-2 | BAIXA | página pública: "fale com o atendimento logo abaixo" sem atendimento abaixo; estornos não apareciam | **corrigido**: na página do pedido, "…no e-mail da compra. Se preferir, fale com o atendimento" (link para a página de Atendimento); estornos da devolução e fora dela, como na conta (só situação, valor e data). Entra na aprovação visual |
| B-3 | BAIXA | registro do R-87 desatualizado; resíduos sem registro e sem dono; rollback sem log; "6 falhas" | **corrigido**: linha do R-87 com o estado honesto (implementado, validado localmente, CI pendente) e o "Pagar" pelo código; resíduos no **R-105** (aceite do dono pendente); `docs/evidence/r87/rollback.log` (ensaio num banco descartável); "7 falhas"; R-103 a R-105 sob o título da revisão do PR #38 |
| B-4 | BAIXA | a migration mudou depois de aplicada em bancos locais (versão do `e212486`) | **anotado** no README da evidência e no PR: banco local ou de demonstração que aplicou a versão do `e212486` deve ser recriado. Homologação e produção nunca a aplicaram |
| B-5 | BAIXA | testes de texto (regex) em vez de comportamento; e-mail do M-2 nunca visto falhando; sem teste do e-mail de estorno nem da rota da etiqueta | **corrigido**: `tests/db/r87-delta-review.test.ts` (logado → código → permissão → Checkout Pro abre; rota da etiqueta com cabeçalhos e 404 sem acesso, só a conta, outro pedido e etiqueta cancelada); e-mails de devolução e estorno num teste próprio, visto falhando no `e212486` |
| nota | — | "Pagar este pedido" na conta × decisão B ("sem botão Pagar") | **para o dono** na aprovação visual (o botão não paga: leva à consulta com código) |
