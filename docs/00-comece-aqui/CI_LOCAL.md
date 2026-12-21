# Testes automáticos (CI) no PC do dono

> [Índice da documentação](../README.md) › **Comece aqui**

> Para o dono do projeto e para o Claude do computador dele. O CI (`.github/workflows/ci.yml`) pode rodar na máquina do
> GitHub ou em **runners self-hosted** no PC do dono. Os passos são os mesmos; muda só onde rodam. A regra de merge
> ([`START_HERE.md`](START_HERE.md) §10) não muda: o check `verify` verde no último commit continua obrigatório — desde
> 18/10/2026 ele só fica verde quando as três partes do CI ficam verdes (§2).

## 0. Estado atual (07/12/2026): o CI roda nas máquinas do GitHub

- Desde **06/12/2026** os jobs rodam no GitHub, com a variável do repositório `CI_RUNNER=ubuntu-24.04`. O `ubuntu-latest` passou a
  ser **Ubuntu 26.04** e quebra o Playwright 1.51.1 (navegador) e o `pg_restore` do `backup-offsite.test`; por isso a versão é
  fixa. O mesmo valor é o **padrão do `ci.yml`** (`vars.CI_RUNNER || 'ubuntu-24.04'`), então, mesmo sem a variável, o CI cai em
  Ubuntu 24.04 e não em `ubuntu-latest`.
- Os runners do PC (`infinity-ci-runner` e `infinity-ci-runner-2`) estão **parados**, com `restart=no` (não sobem sozinhos
  com o Docker Desktop). O PC do dono tem pouca memória: nada de Docker para o CI enquanto isso durar.
- ⚠️ **ATENÇÃO — o repositório é PÚBLICO (r244, BAIXA 3).** Um runner do PC executa o código de qualquer PR, inclusive de **fork** de
  gente de fora, com acesso ao Docker e às pastas do Windows. **Só volte `CI_RUNNER` para `infinity-local` com o repositório PRIVADO ou com a
  aprovação manual de PRs de fora ligada** (GitHub → Settings → Actions → General → *Fork pull request workflows* → exigir aprovação
  para todos). Sem isso, deixe o CI nas máquinas do GitHub (`ubuntu-24.04`).
- **Para voltar aos runners do PC** (só depois da condição acima; PowerShell, Docker Desktop aberto, `gh` logado):

```powershell
gh variable set CI_RUNNER --body infinity-local --repo santosvillalta/Infinity
docker update --restart=unless-stopped infinity-ci-runner infinity-ci-runner-2
docker start infinity-ci-runner infinity-ci-runner-2
```

  Conferir com `docker logs --tail 5 infinity-ci-runner` ("Listening for Jobs"). Para ficar só com um: omita o `-2`.
  Para voltar ao GitHub: `gh variable set CI_RUNNER --body ubuntu-24.04 --repo santosvillalta/Infinity` (ou apague a variável;
  o padrão do `ci.yml` é o mesmo) e `docker update --restart=no` + `docker stop` nos dois contêineres.
- Este documento descreve a instalação dos runners do PC (outubro/2026, quando o repositório era privado). Onde ele disser `ubuntu-latest`, o valor de hoje é `ubuntu-24.04`; onde disser que o repositório é privado, hoje ele é **público** (§0, aviso acima).

## 1. Por quê

**Histórico (outubro/2026):** o repositório era privado e, no plano Free, o GitHub inclui 2.000 minutos por mês de máquina Linux para repositórios privados.
Em 10/10/2026 esses minutos acabaram (cerca de 120 rodadas de 16 min em outubro), e os jobs passaram a ser recusados com
"recent account payments have failed or your spending limit needs to be increased". A alternativa era pagar cerca de
US$ 0,006 por minuto. O dono escolheu a opção sem custo: rodar o mesmo CI no PC dele.

## 2. Como funciona

- `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-24.04' }}`. Com a variável do repositório `CI_RUNNER=infinity-local`, os jobs vão
  para os runners do PC. Sem a variável, voltam para a máquina do GitHub.
- **Partes em paralelo (18/10/2026, decisão do dono):** o CI tem três partes que rodam ao mesmo tempo, cada uma num runner livre,
  e um check final:
  - `verify-static` — typecheck, lint e os testes unitários (`src/`, `config/`; sem banco) — uns 3 min;
  - `verify-db` — Postgres do job, migrations e os testes com banco (`tests/`) — uns 10 min;
  - `verify-e2e` — build de produção e o E2E (suítes main, endereço e Checkout Pro) — uns 12 min;
  - `verify` — o check **obrigatório** do merge (um nome só): verde só se as três partes estiverem verdes; vermelho se qualquer uma
    falhar ou for cancelada.
- Com **um** runner, as partes rodam uma depois da outra (~26 min, como antes). Com **dois**, a rodada cai para uns 13–14 min (§3.1).
- Os runners são o programa oficial do GitHub ([actions/runner](https://github.com/actions/runner)), cada um num contêiner Linux
  dedicado (`scripts/ci-runner/`), com versão fixa e conferida pelo SHA-256 da release. Depois eles se atualizam sozinhos.
- Os contêineres usam a rede do Docker (`--network host`) e o socket do Docker do PC. Assim, o Postgres de serviço do job e o
  servidor do E2E ficam em `localhost`, como na máquina do GitHub. Cada contêiner tem a própria pasta de trabalho (`_work`).
- Cada runner roda um job por vez. Se o PC estiver desligado, os jobs ficam na fila e rodam quando o PC e o Docker Desktop voltarem.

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

### 3.1 Segundo runner no mesmo PC (para o dono; deixa a rodada ~2× mais rápida)

Mesma imagem, outro contêiner, outro nome, **mesma** etiqueta (`infinity-local`) — o GitHub entrega cada parte do CI ao runner que
estiver livre. Rode no PowerShell, na pasta do projeto, com o Docker Desktop aberto e o `gh` logado. O token de registro é gerado na
própria linha (vale 1 hora e não fica em lugar nenhum); ninguém precisa copiar nem colar token:

```powershell
docker run -d --init --name infinity-ci-runner-2 --restart unless-stopped --network host -v /var/run/docker.sock:/var/run/docker.sock infinity-ci-runner:2.337.0
docker exec infinity-ci-runner-2 ./config.sh --unattended --replace --url https://github.com/santosvillalta/Infinity --token $(gh api -X POST repos/santosvillalta/Infinity/actions/runners/registration-token --jq .token) --name infinity-pc-2 --labels infinity-local --work _work
```

Se o `docker run` disser que a imagem não existe, rode antes o `docker build` do §3. Conferir: `docker logs --tail 5
infinity-ci-runner-2` mostra "Listening for Jobs", e `infinity-pc` e `infinity-pc-2` aparecem *Idle* em Settings → Actions →
Runners. Os dois não disputam nada: o Postgres de cada job roda na rede do host, só em 127.0.0.1, numa porta livre de
30000–31999 (`scripts/ci/job-postgres.sh`); a porta do E2E é sorteada entre as livres (20000–29999); e cada contêiner tem a sua
pasta `_work`.

**Memória:** com dois jobs ao mesmo tempo (E2E com o navegador e o servidor; testes com banco), o Docker Desktop precisa de folga.
Se a rodada ficar muito lenta ou algum job morrer sem motivo, aumente a memória em Docker Desktop → Settings → Resources, ou pare o
segundo runner (`docker stop infinity-ci-runner-2`; ele volta com `docker start infinity-ci-runner-2`).

## 4. Voltar atrás

- **Tirar o segundo runner:** `docker rm -f infinity-ci-runner-2` e remova `infinity-pc-2` em Settings → Actions → Runners. O CI
  continua igual, só mais lento (as partes rodam uma depois da outra).
- **Voltar o CI para um job só:** reverter o PR que dividiu o `ci.yml` (o check continua chamando `verify`).
- **Voltar para a máquina do GitHub:**

```bash
gh variable delete CI_RUNNER --repo santosvillalta/Infinity
```

Os próximos jobs vão para `ubuntu-24.04` (máquina do GitHub; com o repositório público não consome a cota de minutos privados). As rodadas que já estavam na fila esperando `infinity-local` continuam esperando: cancele essas
rodadas e faça um push novo, ou feche e reabra o PR. Para remover os runners de vez: `docker rm -f infinity-ci-runner
infinity-ci-runner-2`, depois `docker rmi infinity-ci-runner:2.337.0`, e por fim remova `infinity-pc` e `infinity-pc-2` em
Settings → Actions → Runners.

## 5. Riscos e diferenças em relação à máquina do GitHub

- **Execução de código no PC.** Os runners rodam no PC o código de qualquer branch ou PR deste repositório, com acesso ao Docker
  do PC. Pelo Docker, esse código alcança as pastas do Windows compartilhadas com o Docker Desktop. É aceitável porque o
  repositório **era privado** (hoje é público: ver o aviso do §0) e só o dono e as sessões dele faziam push. Na máquina do GitHub, o mesmo código morria junto com
  a máquina; aqui o efeito pode ficar no PC. Os caminhos de entrada são estes:
  - **Quem faz push roda código no PC antes de qualquer revisão.** O CI de um PR usa o `ci.yml` da própria branch. Isso vale
    para o dono, para as sessões do Claude e para qualquer colaborador.
  - **Dependências e actions de terceiros.** O `pnpm install` executa scripts de instalação das dependências do lockfile. As
    actions estão fixadas por versão (tag), não por SHA.
  - **Persistência.** O mesmo contêiner roda a `main` e os PRs de qualquer branch. Um job pode deixar algo que o seguinte
    encontra.
- **Credenciais dentro do contêiner (conferido em 18/10/2026).** Não há token do GitHub nem variável `PAT` no ambiente dos
  contêineres: as variáveis são só as do sistema (`PATH`, `HOME`, `DEBIAN_FRONTEND`, `RUNNER_ALLOW_RUNASROOT`); o arquivo `.path`
  do runner é o PATH dos jobs, não uma credencial. A única credencial é a do **próprio runner** (`.credentials` e
  `.credentials_rsaparams`, criadas no registro): um job — inclusive o de um PR — roda como root no mesmo contêiner e consegue
  lê-la, e com ela daria para se passar pelo runner e pegar jobs deste repositório. É o risco de todo runner self-hosted que não é
  descartável; fica aceito pelas mesmas razões acima. Se houver qualquer dúvida, remova e registre de novo o runner (§3 ou §3.1):
  isso troca a credencial. **Nunca** ponha um token do GitHub (PAT) no `docker run`, no ambiente ou no `.env` de um runner:
  qualquer job, de qualquer branch, leria o token. Se algum dia um token tiver sido posto lá, **revogue-o** em GitHub → Settings
  → Developer settings → Personal access tokens e recrie o contêiner sem ele.
- **Cuidados que reduzem esse risco:**
  - manter a verificação em duas etapas (2FA) ativa na conta do GitHub;
  - não adicionar colaboradores ao repositório sem pensar: um colaborador passa a poder rodar código no PC;
  - compartilhar com o Docker Desktop o mínimo de pastas do Windows;
  - **nunca tornar o repositório público com estes runners ativos**. O GitHub desaconselha runner self-hosted em repositório
    público, porque um PR de fork rodaria no PC.
- **Não é efêmero.** O checkout limpa o workspace a cada job (`git clean`), mas os pacotes do `apt` e do Playwright ficam
  instalados entre as rodadas. Isso deixa as rodadas mais rápidas.
- **Recursos.** O Docker Desktop tem cerca de 8 GB para tudo, incluindo os bancos de teste das outras sessões. Durante uma
  rodada, o PC fica um pouco mais lento (com dois runners, mais ainda — §3.1). Mantenha o PC acordado enquanto houver rodada: a
  suspensão do Windows pode travar o runner. Com outras sessões rodando suítes ao mesmo tempo, o Vitest chegou a levar o dobro do
  tempo, e testes de concorrência estouraram o prazo padrão. Por isso o CI roda com `--testTimeout=30000 --hookTimeout=60000`. As
  sessões devem rodar localmente só as suítes afetadas e deixar a suíte completa para o CI.
- **Portas.** O Postgres de cada job **não** é um `services:` do GitHub: no runner do PC (contêiner `--network host` no Docker
  Desktop), a porta que o Docker sorteia para um serviço não é alcançável em 127.0.0.1 (só a fixa é). Foi isso que derrubou a 1ª
  rodada do #84, com `P1001`. O `scripts/ci/job-postgres.sh` sobe o Postgres na rede do host, ouvindo **só em 127.0.0.1** (nada
  exposto ao Windows nem à rede), numa porta livre de 30000 a 31999. O banco só é aceito se quem responde na porta for o servidor
  do próprio job; se outro runner tomar a porta no meio, o script tenta outra. O banco é removido no fim, mesmo com falha
  (`if: always()`), e tem teto de vida de 90 min. A porta do servidor do E2E é sorteada entre as livres de 20000 a 29999. As duas
  faixas ficam fora da 5432 do banco de desenvolvimento, das faixas das sessões (3240–3299) e da faixa que o Docker usa (32768+).
  Se não houver porta livre, o job falha antes de começar, sem tocar em dado nenhum.
- **Imagem do Postgres (20/12/2026).** O `docker pull` vem antes do `docker run`, com até 5 tentativas e espera crescente (5, 10, 20 e 40 s).
  Se o ECR Public (`public.ecr.aws/docker/library/postgres:16`) falhar todas, por exemplo com `toomanyrequests` (três jobs caíram assim num
  dia), o script tenta a MESMA imagem oficial no Docker Hub (`docker.io/library/postgres:16`). Imagem já no runner = nada a baixar.

## 6. Se o CI ficar parado ou falhar sem motivo

1. `docker ps -a`: `infinity-ci-runner` (e `infinity-ci-runner-2`, se instalado) precisam estar *Up*. Se não estiverem, abra o
   Docker Desktop.
2. `docker logs --tail 20 infinity-ci-runner`: o normal é "Listening for Jobs" ou "Running job". Se aparecer "runner ainda
   não registrado", o contêiner foi recriado e perdeu o registro: repita o `docker exec … ./config.sh` do §3 (ou do §3.1).
3. Se sobrou um contêiner `ci-pg-…` de um job interrompido (`docker ps --filter label=infinity-ci-pg=1`), apague esse contêiner.
   Ele é do CI: não tem volume nem dado. De qualquer forma, ele se desliga sozinho em 90 min.
4. Depois, rode a rodada de novo: botão "Re-run" no GitHub, ou feche e reabra o PR.
