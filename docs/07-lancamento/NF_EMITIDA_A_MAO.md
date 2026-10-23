# Nota fiscal emitida à mão no lançamento — trava FISCAL da prontidão

**Decisão do dono (15/10/2026, "NF sim, é uma decisão minha" — decisão DELE, sem confirmação do Sebrae):** a loja lança com
**nota fiscal emitida à mão**, **sob pedido do cliente** e **sempre que o comprador for CNPJ**; a NF-e automática (Etapa 27)
vira **pós-lançamento**; o dono acompanha o faturamento perto do **limite do MEI**.

É trava de lançamento → rito completo: este documento (impacto, falhas e rollback) vem **antes** do código; teste antes;
revisão independente; captura da tela de Status do painel em `coordenacao/capturas/nf-manual/` para o "sim" do dono.

## 1. O que muda na prontidão (`src/modules/ops/readiness.ts`, `launchGateChecks`)

- Antes deste PR: `FISCAL` era **sempre BLOQUEADO** (só uma mudança de código liberaria, junto com a Etapa 27).
- Depois: `FISCAL` aceita a **declaração "nota emitida à mão, sob pedido"**, no MESMO formato das declarações
  `BACKUP_RESTORE` e `ALERTS` (variáveis de ambiente do servidor), com **data e responsável**:
  - `FISCAL_MANUAL_INVOICE_DECLARED_AT` — data `AAAA-MM-DD` (a mesma validação das outras: ausente, inválida ou no futuro =
    BLOQUEADO);
  - `FISCAL_MANUAL_INVOICE_DECLARED_BY` — quem responde pela emissão à mão (nome; ausente ou curto demais = BLOQUEADO).
  - Com as duas válidas: **PRONTO**, com o texto "nota emitida à mão, sob pedido e sempre para comprador CNPJ — declarado em
    DD por NOME; NF-e automática (Etapa 27) é pós-lançamento; acompanhe o limite do MEI".
  - Sem a declaração: **continua BLOQUEADO**, com o texto dizendo como declarar.
- Nada mais muda: nenhuma tela do cliente, nenhum fluxo de pedido ou pagamento. O aviso "nota fiscal sob pedido" na loja
  (`NOTA_FISCAL_SOB_PEDIDO.md`) continua como está.

## 2. R-39 e o lançamento

- **R-39** (antes CRITICAL, "não existe emissão fiscal") passa a descrever o processo manual decidido pelo dono e o que
  continua valendo: **nota sempre para comprador CNPJ (decisão do dono)**, nota **sob pedido** para pessoa física, **limite de faturamento
  do MEI** acompanhado pelo dono, e a ausência de confirmação do Sebrae. **Reclassificado para HIGH**, com justificativa: a
  lacuna de código (sem NF-e automática) continua e a conformidade passa a depender de um processo humano (esquecer a nota de um
  CNPJ, passar do limite do MEI) e de uma leitura legal não confirmada — mas deixa de impedir o lançamento por decisão
  registrada do dono, com a trava da prontidão exigindo a declaração com data e responsável.
- `docs/07-lancamento/LAUNCH_READINESS.md`: a Etapa 27 sai do caminho do lançamento (vira pós-lançamento); o gate
  `G-FISCAL` passa a exigir a declaração da emissão à mão.
- `docs/07-lancamento/R-83_R-86_BLOQUEIOS_PRODUCAO.md`: a regra do `FISCAL` é atualizada.

## 3. Impacto

- **Código:** só `launchGateChecks` em `readiness.ts` (e o texto da tela de Status, que já lista a prontidão). `.env.example`
  documenta as duas variáveis. Sem migration, sem tela nova (a tela de Status mostra o item como já mostra os outros).
- **Testes:** `tests/db/production-blockers.test.ts` (o caso "FISCAL é sempre BLOQUEADO" vira "sem declaração → BLOQUEADO; com
  data e responsável → PRONTO; inválida/futura/sem responsável → BLOQUEADO") e `tests/db/ops.test.ts` (com tudo declarado,
  inclusive a nota à mão, a prontidão não tem bloqueio).

## 4. Cenários de falha

| Cenário | Resultado |
|---|---|
| Declaração ausente, data inválida ou no futuro | BLOQUEADO (igual a BACKUP/ALERTS) |
| Responsável ausente ou "x" | BLOQUEADO — a declaração exige quem responde |
| Alguém declara sem o dono ter decidido | a variável é configuração do servidor (só quem faz o deploy); a decisão está registrada aqui e no R-39 |
| Venda para CNPJ sem nota | risco do processo humano (R-39, HIGH): a prontidão não emite nota; o dono emite à mão |
| Faturamento passa do limite do MEI | risco acompanhado pelo dono (R-39) — é gatilho de reabertura (abaixo) |
| Comprador CNPJ sem nota | hoje o CPF/CNPJ é **opcional** no checkout e aparece só no detalhe do pedido ("Documento: …"): o dono confere pedido a pedido. Selo/filtro "CNPJ" na lista e no aviso de venda fica para depois do lançamento |
| Etapa 27 entra depois | a trava volta a ser do código da emissão; a declaração deixa de ser necessária (decisão futura) |

**Reabre / volta a travar se:** a empresa deixar de ser MEI ou o faturamento se aproximar do limite (número definido pelo dono/contador, nunca no código); o Sebrae ou o contador responder contra a leitura do dono; ou a emissão à mão atrasar ou não acompanhar as vendas → revogar a declaração (`pnpm ops:fiscal-declare --revogar --por "<nome>"`, digitando REVOGAR — §7/§8: `FISCAL` volta a "Falta configurar" na hora), a Etapa 27 volta ao caminho do lançamento e o R-39 volta a CRITICAL. Nada disso tem número no código: o limite e a avaliação são do dono e do contador.

## 5. Rollback

- **Sem código novo:** `pnpm ops:fiscal-declare --revogar --por "<nome>"` (digite REVOGAR) → `FISCAL` volta a BLOQUEADO na hora
  (§7/§8). Apagar `FISCAL_MANUAL_INVOICE_DECLARED_AT` (ou `_BY`) do ambiente também trava (a tela de Status lê o ambiente do
  processo em execução — **reinicie o app**).
- **Com deploy:** reverter o PR (a trava volta a ser "sempre BLOQUEADO"). Sem migration.

## 6. Testes (escritos antes do código)

- `FISCAL`: sem declaração → BLOQUEADO; data válida + responsável → PRONTO com o texto da decisão (nota à mão, sob pedido, CNPJ,
  Etapa 27 pós-lançamento, limite do MEI); data inválida, no futuro, ou sem responsável → BLOQUEADO.
- Prontidão com produção completa e todas as declarações (backup, alertas e nota à mão) → nenhum bloqueio.

## 7. Endurecimento da declaração (resíduos da revisão do #67) — desenho ANTES do código (18/10/2026)

Pedido da coordenação: fechar o que for barato dos resíduos que a revisão do #67 deixou abertos (B-1 a B-4, B-9) e a ideia de
processo nº 1 dela — **"declaração por variável de ambiente libera o portão sem prova e sem rastro, inclusive por um agente"**.

| Resíduo | Decisão |
|---|---|
| **Rastro da declaração** (ideia nº 1) | Comando novo **`pnpm ops:fiscal-declare --por "<nome>"`**, rodado **no servidor, num terminal**: mostra a decisão (nota à mão, sob pedido, sempre para CNPJ, limite do MEI, sem confirmação do Sebrae), pede a palavra da ação (**DECLARO**; §8) e grava a auditoria `fiscal.manual_invoice.declared` (data de hoje em Brasília e o responsável); depois imprime as duas linhas do `.env.production`. Sem terminal, **recusado em produção**; fora dela, só ensaio num banco `_test`, que **não vale** na prontidão (§8). Isso **não** impede quem tem o servidor de simular um terminal (§8). A prontidão `FISCAL` só fica PRONTA se a declaração do ambiente **bater com o último registro** (mesma data, mesmo responsável); sem registro, divergente ou **revogado** (`pnpm ops:fiscal-declare --revogar --por "<nome>"`, auditoria `fiscal.manual_invoice.revoked`) → BLOQUEADO, dizendo o que fazer. Banco fora do ar → BLOQUEADO ("não deu para conferir o registro"). |
| **B-1** responsável aceitava qualquer texto de 3+ caracteres ("TODO", "null", "...", controle, 10.000 caracteres) | Validação única de "quem declarou": pelo menos 3 **letras**, no máximo 80 caracteres, **sem** caractere de controle/invisível, e não pode ser marcador ("todo", "null", "undefined", "n/a", "tbd", "xxx", "[configurar…", "change-me", "exemplo"). Sem aspas, `\`, `$` ou crase (achado da autorrevisão: o `.env` não devolve o nome igual, porque o Next expande `$`, e o registro não bateria). Vale para `FISCAL_MANUAL_INVOICE_DECLARED_BY`, para o `--por` do comando e para `BACKUP_PROTECTION_DECLARED_BY` (mesma classe de declaração). |
| **B-2** data sem piso; "futuro" medido em UTC | Piso: a declaração fiscal não pode ser **anterior à decisão do dono (2026-10-15)**; as datas declaradas de `FISCAL` e `ALERTS` abaixo de **2026-01-01** são recusadas como implausíveis (`0000-01-01`, `1900-01-01`); `BACKUP_PROTECTION_DECLARED_AT` e a data de homologação do Mercado Pago têm validação própria, sem esse piso. O corte do "futuro" em UTC fica como está (**limitação aceita**: só deixa declarar "amanhã" das 21h à meia-noite de Brasília, e o registro do comando grava a data de Brasília). |
| **B-3** testes faltando | dia inexistente (`2026-02-30`), data com espaço ou horário, vazia; só o responsável; responsável marcador, com controle, invisível, longo ou sem letras; declaração sem registro, divergente, revogada. O comando sem terminal em produção só foi ENSAIADO à mão nesta rodada; o teste automático veio na 2ª (§8, S-7). |
| **B-4** evidência sem SHA | `docs/evidence/nf-manual-endurecida/` com antes/depois e o SHA, e a saída do typecheck e do lint. |
| **B-9** histórico do `R-83_R-86_BLOQUEIOS_PRODUCAO.md` | nota "(regra até 15/10/2026; hoje vale a declaração da nota à mão)" nos trechos citados. |
| **B-5** "Pronto" × "Atenção" | **já decidido pelo dono** em 16/10 ("O sim, Pronto", registrado em `CURRENT_STATE.md`): com a declaração, o item fica **Pronto**. Nada muda no código. O Manual (cap. 7) passa a dizer que "Pronto" quer dizer "declarado", não "fiscal resolvido". |
| **B-10** a citação da decisão em ~15 arquivos | **não feito** (mexeria em arquivos de PRs abertos); fica para um PR só de texto depois do #64. |

**Cenários de falha (novos).** Alguém põe a variável sem rodar o comando → BLOQUEADO (sem registro). Agente sem terminal tenta
declarar em produção → recusado (e o ensaio fora de produção não vale, §8). Responsável "TODO" → recusado no comando e na prontidão. Dono quer voltar a travar (gatilho de
reabertura do §4) → `--revogar`: BLOQUEADO na hora, mesmo com a variável. Banco fora → BLOQUEADO. Dois registros → vale o último.

**Impacto.** Código: `readiness.ts` (a validação e a conferência do registro; **sem** número novo de checagem — continua o
`FISCAL`), um módulo `src/modules/fiscal/manual-invoice-declaration.ts`, o comando `scripts/ops/fiscal-declare.ts`, a validação do
responsável reaproveitada no backup. Sem migration (a auditoria já existe). Quem já tinha a variável (ninguém em produção ainda)
passa a precisar rodar o comando. Texto da tela de Status: o detalhe do `FISCAL` **bloqueado** passa a citar o comando; o texto de
**Pronto** não muda. **Rollback:** reverter o PR (volta a valer só a variável); sem migration; o registro na auditoria fica como
histórico.

**Resíduos aceitos (revisão de segurança do autor).** (1) Quem tem **escrita no banco** consegue gravar a linha de auditoria sem
o comando — mas aí já controla a loja inteira (mesmo limite da prova do backup, R-04). (2) Quem tem um **terminal** no servidor
roda o comando: a barreira é a palavra digitada (DECLARO) e o registro com data, nome e procedência (§8) — a regra "agente nunca preenche declaração do dono"
está na skill `infinity-secure-change`. (3) O "futuro" da data no ambiente continua medido em UTC (3 h por dia em que "amanhã"
passa); o registro grava a data de Brasília e a prontidão exige que o ambiente seja igual a ela. (4) B-10 (citação repetida) para um
PR só de texto depois do #64.

## 8. 2ª rodada — revisão do #88 (S-1 a S-11), desenho ANTES do código (18/10/2026)

A revisão mostrou que a frase "um agente sem terminal não declara" era falsa: a recusa olhava só `NODE_ENV`/`APP_ENV` **do
processo que quem roda o comando inicia** (`APP_ENV=test` + a variável de confirmação gravavam um registro igual ao de um SIM
digitado). E uma opção escrita errado (`--revoke`) caía em DECLARAR quando o dono queria revogar.

| # | Correção |
|---|---|
| **S-1** (alta) | O registro grava **como** foi confirmado: `via: "terminal"` (digitado num terminal) ou `via: "ensaio"` (sem terminal). **A prontidão só aceita `terminal`**: um registro de ensaio deixa a trava em "Falta configurar". A confirmação sem terminal (ensaio) só é aceita **fora de produção E num banco cujo nome termina em `_test`** (`current_database()`), a mesma regra das travas destrutivas dos testes. Mudar `APP_ENV` no comando não basta mais. |
| **S-2** | Opções numa **lista fechada** (`--por`, `--revogar`, `--motivo`). Recusa opção desconhecida (`--revoke`), `--opcao=valor`, opção repetida, valor que começa com `-` (`--por --motivo` não vira responsável "--motivo") e argumento solto. Uma **palavra por ação**: para declarar, o comando avisa que **isto libera a trava fiscal do lançamento** e pede **`DECLARO`**; para revogar, pede **`REVOGAR`**. "SIM" não confirma nenhuma das duas. |
| **S-3** | **Procedência** no registro: como foi confirmado, se havia terminal, a máquina, o usuário do sistema e `NODE_ENV`/`APP_ENV`. `fiscal.*` passa a aparecer no `pnpm ops:security-audit` (grupo "Loja e integrações", com quem e como). O **e-mail de alerta ao dono** a cada declaração ou revogação (fecha o S-3): o comando avisa o dono logo depois do registro, fora dele; falha de envio nunca desfaz a declaração e fica auditada (`alert.fiscal_notice`) — [`ALERTA_NF_A_MAO_EMAIL.md`](../05-seguranca/ALERTA_NF_A_MAO_EMAIL.md). |
| **S-4** | Declaração e revogação no **mesmo instante** contam como revogada. |
| **S-6** | O responsável não pode ter letra invisível (`Default_Ignorable_Code_Point`, como U+3164) nem ser "Seu Nome", "admin", "agente", "Claude" ou começar com "TODO:". A comparação ambiente × registro normaliza (NFC e espaços): um "José" com espaço especial copiado não fica diferente sem motivo. |
| **S-7** | Testes **automáticos**: as opções do comando; a confirmação sem terminal recusada em produção e com banco que não é `_test`; a variável de outro comando ou a palavra errada não confirmam; registro de ensaio não vale; banco fora → bloqueado; empate. O ensaio manual (`comandos.log`) deixa de ser chamado de teste. |
| **S-8** | Manual e este documento sem promessa falsa. O comando pede a palavra num terminal, mas quem tem acesso ao servidor ou ao banco consegue contornar: simulando um terminal ou escrevendo direto no banco. Por isso a procedência, o relatório de segurança e o aviso por e-mail ao dono (S-3). O piso de 2026 vale só para `FISCAL` e `ALERTS`. "Apagar as declarações" vira `--revogar` (§4 e R-39). O rótulo da tela no cap. 7 do Manual ("Falta configurar") fica com o #86 (combinado com a coordenação). Aqui entra só o texto do comando, já com o rótulo certo. |
| **S-9** | O que vem do registro (data, responsável) passa por limpeza de controle antes de ir para a tela ou o terminal. |
| **S-10** | `launchGateChecks` ganha o aviso de que **não é portão sozinha**: o `FISCAL` só vale depois da conferência do registro no `runReadiness`. |

**Aceitos, com o porquê.** **S-5:** apagar a linha da revogação reativa a declaração antiga se o ambiente ainda tiver as duas
linhas. Também restaurar um backup anterior à revogação. Fazer isso exige escrita no banco, que já é controle da loja inteira.
Fechar de vez pede uma trava só-acréscimo para `fiscal.%` com migration, que fica para um PR próprio. Até lá: depois de restaurar um
backup, revogar de novo se a decisão tiver mudado. **S-11:** o painel que guarda as aspas da linha `_BY="…"` deixa a trava
bloqueada, que é o lado seguro. **Terminal simulado e chamada direta do módulo:** não se fecham por código; o registro diz como
foi.

**Impacto.** Mesmos arquivos da 1ª rodada, mais a separação do comando em `scripts/ops/fiscal-declare-cli.ts`, que é testável.
Sem migration. O registro feito na 1ª rodada (sem `via`) **não vale** depois desta. Ninguém declarou em produção. **Rollback:**
reverter o commit.
