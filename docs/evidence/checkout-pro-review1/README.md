# Checkout Pro — evidências da revisão independente do PR #9 (SHA revisado `60fe798`)

Logs **sanitizados** (sem caminhos locais, credenciais ou códigos de cor). Gerados localmente com gateways SIMULADOS e banco
descartável `*_test` próprio; nenhuma operação financeira real. Testes simulados não substituem a homologação (K1–K8, R-06).

## Como foi reproduzido (`repro.sh`)

```bash
REPO=<clone> SP=<pasta temporária> docs/evidence/checkout-pro-review1/repro.sh 60fe798b5980979bbbb20e2d46fafc3bbaed66ed \
  rev1-60fe798 docs/evidence/checkout-pro-review1/shim-60fe798.py \
  tests/db/helpers/fake-checkout-pro.ts tests/db/checkout-pro-review1.test.ts tests/db/checkout-pro-actions.test.ts
```

Worktree do SHA revisado, banco `infinity_store_cprev1_60fe798_test` com as migrations DAQUELE SHA (até 20261017), testes
ATUAIS copiados (*staged*), shim aplicado depois e `shim.diff` = diff completo do que o shim alterou. Worktree e banco são
removidos no fim.

`shim.diff` (21 linhas): SÓ o ponto de pausa de teste `setChargeBarrierForTests`, no mesmo lugar do código novo (depois da
transação que grava a observação, antes de aplicar a situação). Sem barreira registrada é no-op. Nenhuma asserção removida.

## Resultado: 14 de 25 falham em `60fe798` (`rev1-60fe798/vitest.log`)

| Categoria | Teste | Primeira asserção que falha (no SHA revisado) |
|---|---|---|
| **Financeira** | A1 — approved → in_mediation → status desconhecido | disputa ENCERRADA (`disputeOpen` false, `review1:66`) e expedição liberada |
| **Financeira** | A2 — trabalhador antigo × disputa nova | A sobrescreve B e limpa a disputa (`review1:81`) |
| **Financeira** | A3 — observação válida pausada × retenção nova | A APLICA a aprovação ignorando a retenção (`['approved']`, `review1:98`) |
| **Financeira** | A4 — `approved` antigo/sem data | disputa encerrada sem prova atual (bloqueio `null`, `review1:108`) |
| **Financeira** | B1 — estorno com disputa (painel e pedido) | estorno ACEITO (`review1:129`) |
| **Financeira** | B2 — modalidade manual | estorno ACEITO (`review1:137`) |
| **Financeira** | B4 — disputa gravada enquanto a decisão espera o lock | estorno ACEITO (`result.ok` true, `review1:155`) |
| **Financeira** | B6 — disputa na cobrança adicional | estorno da cobrança em disputa ACEITO (`review1:182`) |
| **Mensagem financeira** | action — falha depois de gravar a sessão | "Não foi possível abrir o pagamento…" sem orientar a não pagar de novo (`actions:88`) |
| **Mensagem financeira** | action — falha do analytics | abertura válida vira erro (`actions:97`) |
| Jornada (achado do E2E) | "Verificar agora" logo depois do retorno | aprovação não aparece dentro do intervalo da descoberta (`actions:134`) |
| Mecanismo novo / schema | C1 — barreiras do banco | colunas/regras da 20261018 inexistentes nesse SHA |
| Mecanismo novo / schema | C2 — queda entre gravar e aplicar | coluna `version` inexistente (`review1:221`) |
| Mecanismo novo / schema | C3 — reparo do polling × retenção | campo `queriedAt` inexistente no client desse SHA (`review1:232`) |

Os 11 que passam no SHA revisado são controles (B3 sem disputa, B5 estorno existente) e as verificações de acesso/ids
forjados/limite/destino fixo das actions e da rota, que já estavam corretas e agora têm teste próprio.
