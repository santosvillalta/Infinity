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

**Reabre / volta a travar se:** a empresa deixar de ser MEI ou o faturamento se aproximar do limite (número definido pelo dono/contador, nunca no código); o Sebrae ou o contador responder contra a leitura do dono; ou a emissão à mão atrasar ou não acompanhar as vendas → apagar as declarações (`FISCAL` volta a BLOQUEADO), a Etapa 27 volta ao caminho do lançamento e o R-39 volta a CRITICAL. Nada disso tem número no código: o limite e a avaliação são do dono e do contador.

## 5. Rollback

- **Sem código novo:** apagar `FISCAL_MANUAL_INVOICE_DECLARED_AT` (ou `_BY`) → `FISCAL` volta a BLOQUEADO (o `pnpm ops:readiness`
  vê na hora; a tela de Status do painel lê o ambiente do processo em execução — **reinicie o app**).
- **Com deploy:** reverter o PR (a trava volta a ser "sempre BLOQUEADO"). Sem migration.

## 6. Testes (escritos antes do código)

- `FISCAL`: sem declaração → BLOQUEADO; data válida + responsável → PRONTO com o texto da decisão (nota à mão, sob pedido, CNPJ,
  Etapa 27 pós-lançamento, limite do MEI); data inválida, no futuro, ou sem responsável → BLOQUEADO.
- Prontidão com produção completa e todas as declarações (backup, alertas e nota à mão) → nenhum bloqueio.
