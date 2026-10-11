# Riscos baixos — parte 3: sobras das revisões de #43, #48, #49 (e, depois, #51, #52 e #53)

> [Índice da documentação](../README.md) › **Riscos e bugs**

> PR dos baixos, parte 3, da fila da coordenação (11/10/2026). Base: `main` `ad53ffd` (com o #48) quando o plano foi escrito;
> depois `87bf067` e, na rodada da revisão do PR #57, `ca4462a` (com o #53). Escrito ANTES dos testes e
> dos textos (regra do `CLAUDE.md`). A parte de #43, #48 e #49 só muda documentação e testes de guarda; a do #54 muda o
> texto do cartão "Cancelar" com cobrança retida e a leitura do topo do pedido (limite de espera). Os itens que dependem de
> PRs ainda abertos (#51, #52, #53) entram numa segunda rodada, depois do merge deles.

## Rodada 1 (agora, sobre a `main`)

### #43 — F1 e F2 (conferência do delta `d77fafb..e18fd7e`)
- **F1 (documentação):** o `R-102_ORCAMENTO_VALORES_APOS_ACEITE.md` só diz "recriar o esquema" para quem aplicou a migration
  com o nome antigo (`…140000`). Isso serve ao banco `_test`, mas destrói um banco local com dados.
  - Regra: escrever o sintoma (a `…160000` falha com "coluna já existe" e depois o Prisma acusa P3009) e a saída sem perder
    dados: como a coluna e o SQL são iguais, marcar a nova como aplicada (`prisma migrate resolve --applied
    20261028160000_quote_accepted_snapshot`) e, para o `migrate status` ficar limpo, apagar a linha `…140000` de
    `_prisma_migrations`. O rollback renomeado não serve a quem aplicou a `…140000` (o `DELETE` procura o nome novo).
  - Produção e CI não têm o problema (nunca aplicaram a `…140000`).
- **F2 (evidência):** a ordem das migrations foi afirmada num cabeçalho digitado no log. Não se refaz: o CI do merge (banco
  vazio) prova a ordem. Fica só a nota aqui.

### #48 — N-1, N-2, N-3 (conferência do delta `0a71f1a..2828d94`)
- **N-1 (documentação):** o `R-103_DESISTENCIA_A_CAMINHO.md` diz "o caminho é o painel do Mercado Pago **ou** o ajuste manual
  do pedido". Para o Checkout Pro (hoje a única forma de pagamento) o servidor recusa qualquer estorno pelo painel da loja,
  inclusive o ajuste. Regra do texto: "hoje, só o painel do Mercado Pago; o ajuste manual só existe para pagamento fora do
  Checkout Pro (cobrança direta, desligada) ou se o A-10 for revertido; o motivo vai na observação interna do pedido".
- **N-2 (documentação):** no rollback, "o segundo depende do primeiro" está invertido (quem depende é o commit das BAIXA,
  listado primeiro); e o título "Testes (falham antes, passam depois)" exagera: B-1 e B-3 são de cobertura e passam no código
  anterior; só o B-8 falha antes.
- **N-3 (evidência):** faltava prova do estado mesclado. O #48 entrou com o CI verde no SHA do merge, que é essa prova. Só a
  nota.

### #49 — B-4, B-5, N-5, D-3, D-4 (revisão `03ae6cb` e conferências seguintes)
- **B-4 (testes de guarda; nada muda no código):** casos que a revisão achou sem teste, todos no mesmo caminho de código de
  `chargeInProgress` (`checkout-sessions.service.ts`):
  - cobrança retida com situação do provedor `in_mediation`, `charged_back`, `authorized`, `refunded` e **nula** → "retida"
    (lado seguro; o caso `refunded` é o resíduo B-3 já registrado);
  - cobrança **direta** (R-37, legado) viva com o Checkout Pro ligado → "em andamento", sem sessão nova;
  - sessão **`failed`** que foi cobrada (`failed_but_charged`) → "em andamento", com a auditoria.
  - Se algum desses falhar, é defeito: para, documenta e corrige com o rito completo (dinheiro).
  - Fica sem teste direto, por exigir um estado que o fluxo atual não produz (o pedido já pago não mostra o bloco de
    pagamento): "cobrança ligada que depois vira retida".
- **B-5 (destino):** "Verificar agora" não consulta nada quando a cobrança viva é **direta** (pedido antigo, sem sessão do
  Checkout Pro). A cobrança direta está desligada por decisão do dono (só Checkout Pro). **Destino: resíduo aceito como
  legado**, escrito no doc do R-89 e na linha do R-89. Se a cobrança direta for religada, isso precisa ser revisto antes.
- **N-5 (documentação e teste):**
  - "cartão recusado → o link volta" ganha a ressalva do prazo: recusado depois do fim do prazo da sessão cai no R-90 (a
    equipe cancela e refaz);
  - "o Pix vence 30 min depois do prazo" é o prazo **pedido** ao Mercado Pago; se o Checkout Pro o respeita é o K2
    (DEPENDÊNCIA DE HOMOLOGAÇÃO);
  - o teste "Pix pendente que depois é CANCELADO" simulava `statusDetail: "expired"`; passa a simular um cancelamento
    (`by_collector`), coerente com o título;
  - evidência de lint por rodada: os logs desta parte trazem o lint dos arquivos alterados.
- **D-3 (teste):** a asserção da cobrança retida passa a travar o texto novo ("Identificamos…") e a recusar o antigo
  ("Recebemos um pagamento", "vamos falar com você").
- **D-4 (documentação):** no doc do R-89, a cobrança retida **não tem alerta ativo** (R-23): a equipe só a vê no painel ou na
  prontidão. Avaliar "Se a situação não mudar, fale conosco." fica para o dono (texto ao cliente; não muda aqui).
- **Fora desta parte** (registrados, sem dono de prazo): "Continuar" por uma ação do servidor (resíduo da página já
  carregada) e o B-3 (retida estornada no painel do Mercado Pago).

### Política de modelos (`START_HERE.md` §10)
Decisão do dono (10/10/2026): Opus 5.5 no trabalho normal; Sonnet 5.5 em conferências simples (delta pequeno, só texto ou só
incorporação da `main`); Fable 5.1 só na revisão final de dinheiro e segurança (Checkout Pro, estorno, estoque, login e
contas, dados pessoais). Vai para o §10, junto do fluxo de revisão.

### Datas: `civilDayBounds` e `endOfStoreDay`
Já unificadas na `main` (vieram com o R-102): `endOfStoreDay` usa `civilDayBounds`, com teste (`dates.test.ts`, "usa a mesma
conta"). Nada a fazer. Observação, sem mudança nesta parte: ainda há filtros do painel que montam o dia com `-03:00` fixo
(`financeiro/page.tsx`, `integracoes/actions.ts`, preços e promoções). O Brasil não tem horário de verão desde 2019, então o
resultado é o mesmo; unificar é limpeza, não risco.

### Pós-lançamento (decisão do dono, 11/10, "E1")
Novo `docs/07-lancamento/POS_LANCAMENTO.md` (backlog pós-lançamento), com link no índice: a etiqueta de envio fica MANUAL no
lançamento; a integração com serviços de frete (gerar etiqueta no painel, rastreio automático, etiqueta de devolução) fica
registrada para depois. Só documentação.

### #54 — conferência do delta `350f606..c23eb0c` (acrescentado em 11/10, depois do merge do #54; escrito antes do código)
**Registro no `RISK_REGISTER.md`** (bloco 111–130; R-111 é do #55), dono: Arquiteto:
- **R-112 (BAIXA-B):** cobrança retida sem desfecho prende o topo "Próxima ação" (`next-step.ts`): só `rejected`/`cancelled`
  encerram a retida; não existe "retida resolvida". O topo fica em "Conferir a cobrança retida…" para sempre (lado seguro;
  Situação e Expedição continuam disponíveis). **Fecha** quando houver o estado "retida resolvida" por decisão humana
  registrada e auditada, lido pelo R-89 e pelo topo, ou com o registro aceito como limitação pelo dono.
- **R-113 (BAIXA-E):** a "Operação de hoje" (`insights.service.ts`) ainda diz "Separar e preparar"/"Despachar…" num pedido
  pago com disputa, retida ou estorno sem confirmação, enquanto o topo do pedido manda conferir. O serviço barra preparar e
  expedir. **Fecha** quando a lista ler as pendências de dinheiro pela mesma função do topo (`orderMoneyAttention`), ou com a
  diferença aceita e documentada.
- **R-114 (resíduo 2, anterior ao #54):** "Cancelar pedido" é aceito com cobrança RETIDA aprovada, e o cartão diz "não
  envolve devolver dinheiro". A equipe pode cancelar achando que não há dinheiro e esquecer de devolver ao cliente.
  - **Correção nesta parte (texto, com teste antes):** com cobrança retida (`money.heldCharge`, a mesma leitura do topo), o
    cartão diz que há uma cobrança retida no Mercado Pago, que cancelar **não** devolve esse dinheiro e que a devolução, se
    for o caso, é pelo painel do Mercado Pago; a confirmação do botão diz o mesmo. Sem retida, o texto continua igual.
  - **Por que não recusar o cancelamento agora:** sem o estado "retida resolvida" (R-112), uma retida já devolvida no
    Mercado Pago continua "retida" para sempre; recusar o cancelamento deixaria o pedido sem saída. A recusa (condição) fica
    para quando o R-112 fechar. Também evita mexer em `cancelOrderPayment`, que o #51 (aberto) altera.
  - **Fecha** com o texto (este PR, "sim" do dono nas capturas) e a **recusa estreita** (revisão do PR #57: recusar só com
    retida que não esteja `refunded`, `rejected` nem `cancelled`), depois do merge do #51 — não precisa esperar o R-112.
- **R-115 (resíduo 3, anterior ao #54):** o aviso A-10 "Estorne no painel do Mercado Pago" aparece também com disputa aberta.
  Se o Mercado Pago permite estornar um pagamento em mediação, e o que isso faz com o desfecho, é **DEPENDÊNCIA DE
  HOMOLOGAÇÃO**. **Fecha** na homologação (etapa 2), com o texto ajustado ao que o Mercado Pago fizer.

**Correções nesta parte:**
- **BAIXA-A:** a leitura do topo (`orderMoneyAttention`) chama a barreira de estorno do banco, que faz `FOR UPDATE` na linha
  do pagamento, sem limite de espera; os comentários dizem "chamar com o pedido travado" e "só leitura".
  - Regra: a leitura do topo roda numa transação curta com `SET LOCAL lock_timeout` (3 s). Se a linha estiver presa por uma
    transação longa, a página falha (erro), nunca mostra "Separar e preparar" por suposição (falha fechada). Os comentários
    passam a dizer a verdade (a barreira trava a linha do pagamento por instantes; o serviço chama com o pedido travado; a
    página chama com limite de espera).
  - Teste antes: com a linha do pagamento travada por outra transação, `orderMoneyAttention` falha em poucos segundos em
    vez de esperar a trava (hoje espera até a outra transação terminar).
  - Cenários: concorrência (a outra transação termina → a página volta a abrir); provedor fora (não se aplica: só banco);
    clique duplo/resposta perdida (não se aplica: só leitura).
- **BAIXA-C:** o doc do #54 promete que "resultado não confirmado" nunca cai no texto normal, mas dois casos caem: sessão do
  Checkout Pro `unknown`/`creating` em pedido aguardando ("Aguardar pagamento", sem botão; o serviço recusa cancelar e o
  bloco do Mercado Pago manda verificar) e estorno parcial `processing` com menos de 10 min ("Separar e preparar"; o valor
  está reservado e o serviço permite preparar). Nenhum move dinheiro errado. Correção: o doc passa a dizer o que vale (sem
  mudança de tela nesta parte).
- **BAIXA-D:** números e frases do doc e da evidência do #54: "23 suítes (359 testes)" → 323; "nenhuma chave `id`" → "nenhum
  campo de id do produto ou da imagem; o `thumb` só tem `url` e `categoryName`"; as capturas são da árvore de trabalho
  equivalente ao `c23eb0c` (feitas antes do commit).
- **BAIXA-F:** `rejects.toThrow()` genérico vira asserção da classe do erro de permissão; um teste de renderização do
  `Section` com `anchorId` (o `id` vai para o título, com `tabIndex={-1}`; sem `anchorId`, nada muda).

**Impacto:** uma tela muda (o cartão "Cancelar" com cobrança retida) — capturas para o "sim" do dono. A leitura do topo ganha
uma transação curta. Sem migration. **Rollback:** reverter o commit; volta o texto antigo do cartão e a leitura sem limite
de espera.

### Revisão independente do PR #57 (`96ac7bb`): APROVADO COM RESSALVAS — correções (escrito antes do código)
- **MÉDIA-1 — o pós-venda continuava com "Não envolve dinheiro":** o "Executar cancelamento" do pós-venda chama o mesmo
  `cancelOrderPayment` e dizia "Não envolve dinheiro" mesmo com cobrança retida. Regra: **a mesma leitura e o mesmo texto** do
  pedido — `chargeInProgress(orderId) === "held"` (a função do R-89, também usada pelo topo) e os textos numa constante única
  (`config/checkout-pro.ts`), usada pelas duas telas. Sem retida, nada muda. Teste antes (estático: as duas telas usam a
  constante sob a condição; banco: cancelar pelo pós-venda com retida aprovada cancela, libera a reserva e a retida continua
  retida, sem exceção aberta). Captura para o "sim" do dono.
- **BAIXA-1 — "Se for o caso" era vago:** o texto passa a separar os casos: aprovada → o cliente pagou, devolva pelo painel do
  Mercado Pago (o e-mail de cancelamento diz que o estorno é feito pelo mesmo meio); pendente → cancele-a lá; em disputa →
  confira antes de devolver (R-115).
- **R-114 no registro:** passa a citar o pós-venda, a promessa do e-mail, o aviso que some da página do cliente depois do
  cancelamento, a visibilidade só pelo topo/prontidão (sem filtro nem alerta, R-23) e, como fechamento, a **recusa estreita**
  (recusar só com retida não `refunded`/`rejected`/`cancelled`: a retida já devolvida tem saída — "Verificar no Mercado Pago"
  e cancelar), que não precisa esperar o R-112; fica para depois do #51 (que altera `cancelOrderPayment`).
- **BAIXA-2:** "banco 145/145" → **134/134** (a soma certa do `after.log`).
- **BAIXA-3:** base, impacto e cenários deste documento atualizados (acima).
- **BAIXA-4:** nota da contagem e regra 3 do registro citam a faixa 111–130; o B-5 do #49 entra nos resíduos da linha do R-89.
- **BAIXA-6:** o teste da trava ganha tempo próprio (20 s) e confere o código `55P03`; o teste estático confere as duas
  mensagens (parágrafo e confirmação) por ramo; teste de banco do cancelamento com retida (MÉDIA-1).
- **BAIXA-7:** comentários de `orders.service.ts` ("só leitura") e `next-step.ts` ("nunca aguardar"); a linha deste documento
  no índice cita o #54; o LEIA-ME das capturas traz o SHA.
- **BAIXA-5** (degradar em vez de a página cair com a trava presa): **rodada 2**, com tela própria.

## Rodada 2 (depois do merge de #51, #52 e #53)
- **#51 — resíduos da revisão `c6ef173`** (achados 2, 4, 5, 7 e 8): merchant order sem gateway da sessão contada como
  "completa"; testes do R-92 (cobrança só observada, merchant order conhecida, recurso desconhecido com o gateway fora); teste
  do R-91 com espera real na trava e a lista de estados vinda de `BLOCKING_SESSION_STATES`; a mesma corrida na cobrança direta
  (desligada); comentário do compose, `restart: "no"` no teste e a janela do R-98 no doc do R-99. Tocam pagamento: rito
  completo.
- **#52 — BAIXA 1 a 5** da conferência do merge `fa73e5e`.
- **R-110** (resíduos de prontidão do R-101, #53).
- **BAIXA-5 da revisão do #57:** com a trava da linha do pagamento presa, o topo mostra "não foi possível ler as pendências de
  dinheiro — recarregue" em vez de a página cair (tela nova).

## Impacto e rollback (rodada 1)
- Sem migration. **Código de produção:** só o do #54 e o da revisão do #57 (texto do cancelamento com cobrança retida no pedido
  e no pós-venda; leitura do topo com limite de espera). **Telas:** o cartão "Cancelar" do pedido e o "Executar cancelamento"
  do pós-venda, só com cobrança retida (capturas para o "sim" do dono). O resto são documentos e testes de guarda.
- Rollback: reverter os commits. Voltam os textos antigos ("não envolve dinheiro") e a leitura sem limite de espera; os testes
  de guarda somem.

## Cenários de falha (regra do dono)
- **Testes da B-4** (dinheiro retido, cobrança legada viva, sessão falha cobrada): se algum falhar, parar e corrigir com o rito.
- **R-114 — cancelar com cobrança retida** (pedido e pós-venda chamam o mesmo `cancelOrderPayment`):
  - *retida aprovada:* o cancelamento passa (decisão abaixo), a reserva é liberada, a retida continua registrada e visível no
    topo do pedido, no bloco do Mercado Pago e na prontidão; o texto manda devolver pelo painel do Mercado Pago (o e-mail de
    cancelamento promete o estorno pelo mesmo meio);
  - *retida pendente:* cancelar o pedido não a cancela no Mercado Pago (só as cobranças ligadas): o texto manda cancelá-la lá;
  - *retida em disputa:* o texto manda conferir antes de devolver (R-115, dependência de homologação);
  - *retida que chega depois de a página carregar:* o cancelamento passa sem o aviso; o topo do pedido passa a mostrá-la
    (corrida só no aviso, aceita);
  - *cancelar × aviso do Mercado Pago:* as duas transações travam o pedido e convergem (sem mudança).
- **BAIXA-A — trava presa por mais de 3 s:** a página do pedido falha inteira (lado seguro; degradar é a BAIXA-5 da revisão do
  #57, na rodada 2).
