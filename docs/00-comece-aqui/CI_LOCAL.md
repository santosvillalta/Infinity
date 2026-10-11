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
docker run -d --init --name infinity-ci-runner --restart unless-stopped --network host -v /var/run/docker.sock:/var/run/docker.sock infinity-ci-runner:2.337.0
docker exec infinity-ci-runner ./config.sh --unattended --replace --url https://github.com/santosvillalta/Infinity --token $(gh api -X POST repos/santosvillalta/Infinity/actions/runners/registration-token --jq .token) --name infinity-pc --labels infinity-local --work _work
gh variable set CI_RUNNER --body infinity-local --repo santosvillalta/Infinity
```

O token de registro é gerado na hora e vale 1 hora. Ele não fica na imagem nem no `docker run`. O que fica no contêiner
é a credencial do próprio runner. O `--restart unless-stopped` faz o runner voltar sozinho quando o Docker Desktop abre.
O `--init` recolhe processos que sobrarem de um job interrompido.

Conferir: `docker logs --tail 5 infinity-ci-runner` deve mostrar "Listening for Jobs", e o runner `infinity-pc` aparece
como *Idle* em GitHub → Settings → Actions → Runners.

## 4. Voltar para a máquina do GitHub

```bash
gh variable delete CI_RUNNER --repo santosvillalta/Infinity
```

Os próximos jobs vão para `ubuntu-latest`, que precisa de minutos do plano ou de limite de gastos. Os minutos grátis voltam
a cada ciclo de cobrança. As rodadas que já estavam na fila esperando `infinity-local` continuam esperando: cancele essas
rodadas e faça um push novo, ou feche e reabra o PR. Para remover o runner de vez: `docker rm -f infinity-ci-runner`, depois
`docker rmi infinity-ci-runner:2.337.0`, e por fim remova `infinity-pc` em Settings → Actions → Runners.

## 5. Riscos e diferenças em relação à máquina do GitHub

- **Execução de código no PC.** O runner roda no PC o código de qualquer branch ou PR deste repositório, com acesso ao Docker
  do PC. Pelo Docker, esse código alcança as pastas do Windows compartilhadas com o Docker Desktop. É aceitável porque o
  repositório é **privado** e só o dono e as sessões dele fazem push. Na máquina do GitHub, o mesmo código morria junto com
  a máquina; aqui o efeito pode ficar no PC. Os caminhos de entrada são estes:
  - **Quem faz push roda código no PC antes de qualquer revisão.** O CI de um PR usa o `ci.yml` da própria branch. Isso vale
    para o dono, para as sessões do Claude e para qualquer colaborador.
  - **Dependências e actions de terceiros.** O `pnpm install` executa scripts de instalação das dependências do lockfile. As
    actions estão fixadas por versão (tag), não por SHA.
  - **Persistência.** O mesmo contêiner roda a `main` e os PRs de qualquer branch. Um job pode deixar algo que o seguinte
    encontra.
- **Cuidados que reduzem esse risco:**
  - manter a verificação em duas etapas (2FA) ativa na conta do GitHub;
  - não adicionar colaboradores ao repositório sem pensar: um colaborador passa a poder rodar código no PC;
  - compartilhar com o Docker Desktop o mínimo de pastas do Windows;
  - **nunca tornar o repositório público com este runner ativo**. O GitHub desaconselha runner self-hosted em repositório
    público, porque um PR de fork rodaria no PC.
- **Não é efêmero.** O checkout limpa o workspace a cada job (`git clean`), mas os pacotes do `apt` e do Playwright ficam
  instalados entre as rodadas. Isso deixa as rodadas mais rápidas.
- **Recursos.** O Docker Desktop tem cerca de 8 GB para tudo, incluindo os bancos de teste das outras sessões. Durante uma
  rodada, o PC fica um pouco mais lento. Mantenha o PC acordado enquanto houver rodada: a suspensão do Windows pode travar o
  runner. Com outras sessões rodando suítes ao mesmo tempo, o Vitest chegou a levar o dobro do tempo, e testes de
  concorrência estouraram o prazo padrão. Por isso o CI roda com `vitest run --testTimeout=30000 --hookTimeout=60000`. As sessões
  devem rodar localmente só as suítes afetadas e deixar a suíte completa para o CI.
- **Portas.** Durante o job, o Postgres de serviço ocupa a porta **55432** do PC e o E2E ocupa a **3200**. Elas foram escolhidas
  para não colidir com o banco de desenvolvimento (`docker compose up -d`, porta 5432). Se alguma estiver ocupada, o job
  falha em "Initialize containers" ou no E2E, sem tocar em dado nenhum.

## 6. Se o CI ficar parado ou falhar sem motivo

1. `docker ps -a`: o `infinity-ci-runner` precisa estar *Up*. Se não estiver, abra o Docker Desktop.
2. `docker logs --tail 20 infinity-ci-runner`: o normal é "Listening for Jobs" ou "Running job". Se aparecer "runner ainda
   não registrado", o contêiner foi recriado e perdeu o registro: repita o `docker exec … ./config.sh` do §3.
3. Se sobrou um contêiner `postgres` de um job interrompido ocupando a 55432, apague esse contêiner. Ele é do CI: não tem
   volume nem dado.
4. Depois, rode a rodada de novo: botão "Re-run" no GitHub, ou feche e reabra o PR.
