# Evidência — "Falar com o cliente", parte 1 (orçamento e pedido)

Documento: [`docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md`](../../03-funcionalidades/FALAR_COM_O_CLIENTE.md). Rodado localmente
com banco de teste descartável e e-mail em memória (nenhum envio real). O CI do PR é a prova oficial.

Ordem: documento (`ab19837`) → testes (`4f7dd98`) → **antes** → código → **depois**.

| Arquivo | O que mostra |
|---|---|
| `before.log` | No código de `4f7dd98` (só plano e testes), os 26 testes novos falham: a regra do aviso, o e-mail por vínculo e o serviço (abrir/reaproveitar a conversa, acesso pela entidade, fila separada) não existem. |
| `after.log` | Depois: typecheck e lint sem erros; build compila. Unidade 29/29. Banco, um arquivo por vez, **201/201**: conversa da loja 18 (abrir/reaproveitar, corrida, limite de e-mails, e-mail sem conteúdo, acesso sem código recusado, R-87, nada muda no orçamento/pedido, bloqueios, permissão, abas da fila) + Atendimento, R-87, R-71, SEC-01, R-72, orçamentos, B-10, hardening e visão geral sem regressão. |

**Depois do `before.log`, só o preparo do teste de banco mudou** (nenhuma regra, nenhuma expectativa): a equipe do teste passou
a ser criada no banco (`staffUser`) porque a mensagem guarda o autor (chave estrangeira), e a recusa sem permissão passou a
conferir o motivo (`support.reply`).

**Incorporação da `main` `2f7b49b` (#59, painel de impacto):** conflitos resolvidos em `config/admin-actions.ts` (as entradas
do atendimento do #59 + `support.staff_message`), na tela do orçamento (as duas importações) e no `RISK_REGISTER` (LOW 45 =
44 da `main` + R-120; tabela de blocos com R-117–R-118 do #59, R-119 do #61, R-120 deste PR). A action nova está no registro
`ACTION_IMPACT` (`atendimento/staffConversationAction` → `support.staff_message`). Depois: registro 36/36, textos 5 + 8 + 10,
conversa da loja 8 + 18, Atendimento 24 + 10, templates 3 — todos verdes; typecheck e lint limpos.

Capturas (painel do orçamento e do pedido, Atendimento com as abas e o vínculo, e-mails, telas do cliente pelo código;
computador e celular): pasta da coordenação `capturas/conversa-orcamento/`.

## Revisão completa do PR #62 (SHA `8f38317`): M-1, M-2, M-3 e baixos

Primeiro a `main` **`a662d2f`** foi incorporada (`48ba5bd`; conflito só no `RISK_REGISTER`), depois os testes **antes**, sobre
o código combinado, e só então a correção.

| Arquivo | O que mostra |
|---|---|
| `revisao-before.log` | `tests/db/staff-conversation-review.test.ts`: **6 de 7 falham** (M-1: o caso fica com o cliente antigo e o link do aviso aponta para uma conta que não vê a conversa; M-3: não há tetos nem destino na auditoria). O do destinatário digitado já passava (a entrada `.strict()` já recusava) e fica para travar a regra. Unidade do aviso fixo: 3 de 3 falham (não existe). |
| `revisao-after.log` | Depois: os 7 + a unidade passam; typecheck e lint limpos; suítes afetadas, um arquivo por vez (conversa da loja, Atendimento, rota, RBAC, registro de impacto) — todas verdes. |
| `rollback-before.log` | M-2, ensaio com o rollback ANTIGO: termina "com sucesso", a conversa da loja vira `account` e continua visível pela regra antiga (só `customer_id`) — a exposição apontada pela revisão. |
| `rollback.log` + `rollback-rehearsal.sh` | M-2, rollback novo (fail-closed): com conversa da loja **recusa** sem mudar nada (saída 3); depois que o destino das conversas é decidido, reverte; reaplicar a migration volta tudo. Banco descartável apagado no fim. |

Baixos tratados no mesmo push: **B-1** (histórico e e-mails do detalhe do Atendimento sem códigos crus), **B-2** (o painel só diz
"tenta de novo" quando o job de fato tenta), **B-3** (rótulo da resposta: nem toda resposta gera e-mail), **B-4** (doc do "viu"),
**B-8** (índice `docs/README.md`, doc §4/§5, este README com os logs da rodada) e **B-9** (R-120 completo e MEDIUM, como o R-111).
As capturas da rodada (aviso fixo, primeiro envio — B-6 —, conta → Atendimento com caso da loja, celular) ficam para depois do
CI verde, como a revisão pediu (pasta da coordenação, com o SHA no LEIA-ME).
