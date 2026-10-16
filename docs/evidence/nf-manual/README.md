# Evidência — nota fiscal emitida à mão no lançamento (trava FISCAL)

Documento: [`docs/07-lancamento/NF_EMITIDA_A_MAO.md`](../../07-lancamento/NF_EMITIDA_A_MAO.md). Decisão do dono (15/10/2026, "NF
sim, é uma decisão minha" — decisão DELE, sem confirmação do Sebrae). Rodado localmente com banco de teste descartável.

Ordem: documento (`c4043d9`) → testes (`16ae1d0`) → **antes** → código → **depois**.

| Arquivo | O que mostra |
|---|---|
| `before.log` | No código de `16ae1d0`, a trava é "sempre BLOQUEADA": sem declaração ela não diz como declarar; com data + responsável não fica PRONTA; na prontidão completa ainda sobra o FISCAL. (As 2 falhas extras do `ops` são só deste Windows.) |
| `after.log` | Depois: bloqueios 15/15 (sem declaração → BLOQUEADO; data + responsável → PRONTO com o texto da decisão; inválida, futura ou sem responsável → BLOQUEADO); na prontidão completa com todas as declarações, nenhum bloqueio; admin-ops, prontidão do Google, homologação do Checkout Pro e fuso sem regressão; typecheck limpo; build ok. |

Depois do `before.log`, só o tipo de uma lista do teste mudou (`as Record<string, string>[]`, para o typecheck).

Captura da tela de Status (sem e com a declaração; computador e celular): pasta da coordenação `capturas/nf-manual/`.
