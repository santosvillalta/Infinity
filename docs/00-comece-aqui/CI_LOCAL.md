# Testes automáticos (CI) no PC do dono

> [Índice da documentação](../README.md) › **Comece aqui**

> Para o dono do projeto e para o Claude do computador dele. O CI (`.github/workflows/ci.yml`) pode rodar na máquina do
> GitHub ou num **runner self-hosted** no PC do dono. Os passos são os mesmos; muda só onde rodam. A regra de merge
> ([`START_HERE.md`](START_HERE.md) §10) não muda: o check `verify` verde no último commit continua obrigatório.

## 1. Por quê

O repositório é privado. No plano Free, o GitHub inclui 2.000 minutos por mês de máquina Linux para repositórios privados.
Em 10/10/2026 esses minutos acabaram (cerca de 120 rodadas de 16 min em outubro), e os jobs passaram a ser recusados com
"recent account payments have failed or your spending limit needs to be increased". A alternativa era pagar cerca de
US$ 0,006 por minuto. O dono escolheu a opção sem custo: rodar o mesmo CI no PC dele.

## 2. Como funciona

- `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}`. Com a variável do repositório `CI_RUNNER=infinity-local`, o job vai
  para o runner do PC. Sem a variável, volta para a máquina do GitHub.
- O runner é o programa oficial do GitHub ([actions/runner](https://github.com/actions/runner)), num contêiner Linux
  dedicado (`scripts/ci-runner/`), com versão fixa e conferida pelo SHA-256 da release. Depois ele se atualiza sozinho.
- O contêiner usa a rede do Docker (`--network host`) e o socket do Docker do PC. Assim, o Postgres de serviço do job e o
  servidor do E2E ficam em `localhost`, como na máquina do GitHub.
- Um job por vez. Se o PC estiver desligado, o job fica na fila e roda quando o PC e o Docker Desktop voltarem.

## 3. Instalar (uma vez)

Na pasta do projeto, no PowerShell, com o Docker Desktop aberto e o `gh` logado na conta dona do repositório. No Git Bash,
ponha `MSYS_NO_PATHCONV=1` antes dos comandos `docker run` e `docker exec`.

```powershell
docker build -t infinity-ci-runner:2.337.0 scripts/ci-runner
docker run -d --name infinity-ci-runner --restart unless-stopped --network host -v /var/run/docker.sock:/var/run/docker.sock infinity-ci-runner:2.337.0
docker exec infinity-ci-runner ./config.sh --unattended --replace --url https://github.com/santosvillalta/Infinity --token $(gh api -X POST repos/santosvillalta/Infinity/actions/runners/registration-token --jq .token) --name infinity-pc --labels infinity-local --work _work
gh variable set CI_RUNNER --body infinity-local --repo santosvillalta/Infinity
```

O token de registro é gerado na hora, vale 1 hora e não fica gravado na configuração do contêiner. O
`--restart unless-stopped` faz o runner voltar sozinho quando o Docker Desktop abre.

Conferir: `docker logs --tail 5 infinity-ci-runner` deve mostrar "Listening for Jobs", e o runner `infinity-pc` aparece
como *Idle* em GitHub → Settings → Actions → Runners.

## 4. Voltar para a máquina do GitHub

```bash
gh variable delete CI_RUNNER --repo santosvillalta/Infinity
```

Os próximos jobs vão para `ubuntu-latest`, que precisa de minutos do plano ou de limite de gastos. Os minutos grátis voltam
a cada ciclo de cobrança. Para remover o runner de vez: `docker rm -f infinity-ci-runner`, depois
`docker rmi infinity-ci-runner:2.337.0`, e por fim remova `infinity-pc` em Settings → Actions → Runners.

## 5. Riscos e diferenças em relação à máquina do GitHub

- **Execução de código no PC.** O runner roda no PC o código de qualquer branch ou PR deste repositório, com acesso ao Docker
  do PC, que por sua vez alcança os arquivos do Windows. É aceitável porque o repositório é **privado** e só o dono e as
  sessões dele fazem push. Isso exige duas coisas:
  - manter a verificação em duas etapas (2FA) ativa na conta do GitHub;
  - **nunca tornar o repositório público com este runner ativo**. O GitHub desaconselha runner self-hosted em repositório
    público, porque um PR de fork rodaria no PC.
- **Não é efêmero.** O checkout limpa o workspace a cada job (`git clean`), mas os pacotes do `apt` e do Playwright ficam
  instalados entre as rodadas. Isso deixa as rodadas mais rápidas.
- **Recursos.** O Docker Desktop tem cerca de 8 GB para tudo, incluindo os bancos de teste das outras sessões. Durante uma
  rodada, o PC fica um pouco mais lento.
- **Portas.** Durante o job, o Postgres de serviço ocupa a porta 5432 do PC e o E2E ocupa a 3200. Nenhuma sessão usa essas
  portas: as faixas das sessões começam em 3240 e 5436.
