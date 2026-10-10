# Checkout Pro — evidências das revisões independentes do PR #9 (SHAs revisados `60fe798` e `b800162`)

Logs **sanitizados** (sem caminhos locais, credenciais ou códigos de cor) e VERSIONADOS: `rev1-60fe798/vitest.log` e
`rev2-b800162/vitest.log` (o `.gitignore` ignora `*.log`; estes foram adicionados explicitamente — na entrega de `b800162` o log
da 1ª rodada tinha ficado de fora por isso). Gerados localmente com gateways SIMULADOS e banco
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

## 1ª revisão — resultado: 14 de 25 falham em `60fe798` (`rev1-60fe798/vitest.log`)

Resumo: **11 financeiras** (8 de dinheiro/estoque/estorno, 2 de mensagem financeira, 1 de jornada), **3 dependentes do mecanismo/schema novo** (C1–C3).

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

## 2ª revisão — SHA `b800162` (`rev2-b800162/`)

Achado: `nextDispute` (e o trigger da 20261018) encerrava `in_mediation` com `approved`/`refunded` e data posterior MESMO
quando a validação da cobrança resultava em `held_*` — limpava `dispute_open` e liberava estorno novo. Correção: serviço
(`validated` = veredito final `linked`, anterior e novo) + migration aditiva 20261019 (função-guarda exige
`OLD.verdict = NEW.verdict = 'linked'` para encerrar).

```bash
REPO=<clone> SP=<pasta temporária> docs/evidence/checkout-pro-review1/repro.sh b800162bafde550efc696e3791a72092ac5b5f5d \
  rev2-b800162 - tests/db/checkout-pro-review2.test.ts
```

**Sem shim** (`shim.diff` vazio): o SHA revisado já tem todos os pontos de teste usados. Migrations daquele SHA (até 20261018).

**Resultado: 6 de 7 falham em `b800162`** — todas FINANCEIRAS; nenhuma depende de mecanismo/schema novo.

| Categoria | Teste | Primeira asserção que falha (no SHA revisado) |
|---|---|---|
| **Financeira** | D1 — aprovação mais recente com VALOR divergente | disputa ENCERRADA com `held_amount` (`disputeOpen` false, `review2:80`) |
| **Financeira** | D2 — CONTA divergente | disputa ENCERRADA com `held_account` (`review2:96`) |
| **Financeira** | D2 — AMBIENTE divergente | disputa ENCERRADA com `held_environment` (`review2:96`) |
| **Financeira** | D2 — IDENTIDADE divergente | disputa ENCERRADA com `held_identity` (`review2:96`) |
| **Financeira** | D4 — retenção anterior + resposta posterior "boa" | disputa ENCERRADA sobre a retida (`review2:120`) |
| **Financeira (barreira do banco)** | D5 — SQL direto | o banco ACEITA encerrar disputa com veredito retido (`'ACEITO'`, `review2:132`) |

O que passa no SHA revisado é o controle D3 (resolução válida e atual libera — continua liberando com a correção).
