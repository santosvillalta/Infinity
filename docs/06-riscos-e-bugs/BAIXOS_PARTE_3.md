# Riscos baixos — parte 3: sobras das revisões de #43, #48, #49 (e, depois, #51, #52 e #53)

> [Índice da documentação](../README.md) › **Riscos e bugs**

> PR dos baixos, parte 3, da fila da coordenação (11/10/2026). Base: `main` `ad53ffd` (com o #48). Escrito ANTES dos testes e
> dos textos (regra do `CLAUDE.md`). **Esta rodada não muda código de produção:** só documentação e testes de guarda. Os itens
> que dependem de PRs ainda abertos (#51, #52, #53) entram numa segunda rodada, depois do merge deles.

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

## Rodada 2 (depois do merge de #51, #52 e #53)
- **#51 — resíduos da revisão `c6ef173`** (achados 2, 4, 5, 7 e 8): merchant order sem gateway da sessão contada como
  "completa"; testes do R-92 (cobrança só observada, merchant order conhecida, recurso desconhecido com o gateway fora); teste
  do R-91 com espera real na trava e a lista de estados vinda de `BLOCKING_SESSION_STATES`; a mesma corrida na cobrança direta
  (desligada); comentário do compose, `restart: "no"` no teste e a janela do R-98 no doc do R-99. Tocam pagamento: rito
  completo.
- **#52 — BAIXA 1 a 5** da conferência do merge `fa73e5e`.
- **R-110** (resíduos de prontidão do R-101, #53).

## Impacto e rollback (rodada 1)
- Sem migration, sem código de produção e sem tela. Só documentos e testes.
- Rollback: reverter o commit. Os testes de guarda somem; nada no sistema muda.

## Cenários de falha (regra do dono)
Não se aplicam a mudanças de comportamento (não há). Os testes da B-4 **são** cenários de falha do R-89 (dinheiro retido,
cobrança legada viva, sessão falha cobrada): se algum falhar, a regra é parar e corrigir com o rito completo.
