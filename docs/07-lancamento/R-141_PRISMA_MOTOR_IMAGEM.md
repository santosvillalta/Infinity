# R-141 — o Prisma sem motor na imagem de produção (worker, backup, seed e prontidão)

> [Índice da documentação](../README.md) › **Lançamento**

> Achado na 1ª subida no VPS de produção (23/10/2026, implantação da fase 0 — `IMPLANTACAO_SERVIDOR.md`). Número reservado pela
> coordenação. Escrito ANTES da correção (regra do `CLAUDE.md`). Branch `claude/r141-prisma-openssl`, base `main` `c09d504`.

## Problema
O Prisma escolhe o motor de consultas (`libquery_engine-<plataforma>.so.node`) pela versão do OpenSSL que encontra no sistema:
- **ao gerar** (`prisma generate`, no `postinstall` do estágio `deps` e de novo no `build`), a imagem `node:22-bookworm-slim` não
  tem OpenSSL → o Prisma avisa "failed to detect the libssl/openssl version", assume `debian-openssl-1.1.x` e só baixa esse motor;
- **ao rodar** no estágio `tools`, o `postgresql-client-16` (do backup R-04) trouxe a `libssl3` → o Prisma detecta
  `debian-openssl-3.0.x`, procura esse motor e não acha.

Efeito na produção (provado no VPS): **todos os jobs do worker** (`checkout-pro`, `reconcile-refunds`, `retry-notifications`,
`security-alerts`, `payment-reminders`, `purge-access-code-failures`…) terminam em `job.error`; o **backup fora do servidor**
(R-04) falha; o **seed** (1º administrador) e o **`ops:readiness`** abortam. O `app` funciona por acaso: sem libssl nenhuma, ele
também "chuta" 1.1.x e acerta o motor que existe — com o mesmo aviso no log.

Por que ninguém viu antes: o CI e o desenvolvimento rodam fora do Docker (motor `native`); a demonstração local usa o `app` e o
backup foi provado fora da imagem.

Dinheiro: com o Checkout Pro ligado, o job `checkout-pro` é quem observa sessões e cobranças sem retorno do navegador, e o
`reconcile-refunds` confere estornos. Parados, nada é liquidado nem liberado por engano (lado seguro), mas pagamento confirmado
só pelo job fica sem conciliar e os alertas de segurança e lembretes não saem.

## Correção
Instalar o pacote `openssl` (e com ele a `libssl3`) **no estágio `base`**, antes do `pnpm install`/`prisma generate`, e **no
estágio `app`**. Assim o Prisma detecta `debian-openssl-3.0.x` nos dois momentos, gera esse motor e o encontra em execução, nas
duas imagens. Alternativa descartada: `binaryTargets = ["native", "debian-openssl-3.0.x"]` no `schema.prisma` — muda o gerador
para todos os ambientes (Windows/CI baixam um motor a mais) e mantém o `app` adivinhando o OpenSSL.

## Teste (antes da correção)
`scripts/ci/docker-image-smoke.sh` constrói `tools` e `app` e roda, contra um Postgres 16 descartável e em ambiente de produção
(segredos aleatórios, nenhuma integração real, **sem** `PRISMA_QUERY_ENGINE_LIBRARY`): migrations, uma rodada dos jobs, a
prontidão (tem de conectar no banco) e o `/api/health` do app; falha com motor ausente, `job.error`, aviso de libssl ou health
diferente de 200. Mais um teste estático no Vitest (`config/__tests__/r141-dockerfile-openssl.test.ts`) que roda no CI: o
`openssl` é instalado no `base` antes do 1º `pnpm install` e no `app`.
- Antes (`main` `c09d504`): `docs/evidence/r141/before.log` — falha.
- Depois: `docs/evidence/r141/after.log` — passa.

O smoke não entra no CI agora: o CI roda no runner do PC do dono, dentro de um contêiner, e construir imagens lá exige acesso ao
Docker do host (decisão de infraestrutura da coordenação). Fica como comando para rodar antes de cada mudança no `Dockerfile` e
antes de cada implantação de imagem nova.

## Análise de impacto
- **Imagens:** +~3 MB (`openssl` + `libssl3`) em cada uma. Nenhuma mudança de código da loja, schema, migration ou configuração.
- **CI, desenvolvimento e E2E:** não usam o `Dockerfile` — nada muda.
- **Demonstração local** (`docker-compose.demo.yml`): usa as mesmas imagens; passa a ter o motor certo também no `tools`.
- **Produção:** depois do merge, `infinity-atualizar` reconstrói; então apagar a linha `PRISMA_QUERY_ENGINE_LIBRARY` do
  `.env.production` (com ela, o Prisma usaria o motor 1.1.x, que não existe mais na imagem nova → tudo pararia).
- **Cenários da regra do dono:** resposta perdida, duplicidade, clique duplo, concorrência, atraso, provedor fora e acesso de
  outra pessoa não mudam — a correção só faz o processo achar o motor; nenhuma regra de cobrança, estorno ou estoque muda. O
  efeito é religar os jobs que já existiam e já foram revisados.

## Rollback
- **Código:** reverter o PR (só o `Dockerfile`, o teste e o smoke).
- **Servidor:** voltar à imagem anterior (`infinity-atualizar <commit anterior>`) **e** repor a linha
  `PRISMA_QUERY_ENGINE_LIBRARY='/app/src/generated/prisma/libquery_engine-debian-openssl-1.1.x.so.node'` (o contorno atual).
  As duas coisas juntas: imagem nova + contorno = motor ausente.

## Resultado (23/10/2026)
| Verificação | Antes (`main`) | Depois |
|---|---|---|
| `config/__tests__/r141-dockerfile-openssl.test.ts` | 2 de 3 falham ([`static-before.log`](../evidence/r141/static-before.log)) | 3/3 ([`static-after.log`](../evidence/r141/static-after.log)) |
| `scripts/ci/docker-image-smoke.sh` (imagens reais, Docker do PC do dono) | **falha**: "worker sem motor do Prisma" ([`before.log`](../evidence/r141/before.log)) | **passa**: migrations; os 14 jobs `job.ok` (inclusive `checkout-pro`, `reconcile-refunds`, `retry-notifications`, `security-alerts`); prontidão conecta no banco; `/api/health` 200 sem o aviso de libssl ([`after.log`](../evidence/r141/after.log)) |
| `backup-infra`, `compose-prod`, `risk-register`, `evidence-local-paths` | — | verdes |

Mudança de código: só o `Dockerfile` (duas linhas `RUN apt-get install … openssl`, no `base` e no `app`). O teste estático foi
ajustado para ignorar comentários (o texto do próprio comentário cita `pnpm install`) e continua falhando no `Dockerfile` antigo.
Depois do merge, no servidor: `infinity-atualizar` (reconstrói as imagens) e **só então** apagar a linha `PRISMA_QUERY_ENGINE_LIBRARY`
do `.env.production` e reiniciar (`infinity-compose up -d --no-build app worker backup`), conferindo `job.ok` no worker.
