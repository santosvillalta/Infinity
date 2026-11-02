# Implantação no servidor de produção (VPS) — roteiro de instalação, atualização e rollback

> [Índice da documentação](../README.md) › **Lançamento**

> Fase 0 do [`PRODUCTION_ROLLOUT_PLAN.md`](PRODUCTION_ROLLOUT_PLAN.md): a loja no ar, **fechada ao público** (senha de porta) e
> **escondida do Google**, com pagamento online desligado. Primeira instalação: 23/10/2026. Scripts: [`scripts/deploy/`](../../scripts/deploy/).
> Este documento **não** traz IP, senha, chave nem token. O IP do servidor fica com o dono e a coordenação.

## 1. Desenho

```
Visitante ──HTTPS──► Cloudflare (proxy, "Full (strict)") ──HTTPS, só das faixas do Cloudflare──► nginx (VPS)
   nginx: senha de porta (fase 0) · noindex · X-Real-IP = IP real (CF-Connecting-IP só de faixa Cloudflare)
   └─► 127.0.0.1:3000  app (Next.js)  ─┐
       worker (jobs) · backup (R-04) ──┼─► db (Postgres 16, sem porta publicada)
       migrate (só no deploy)  ────────┘
```

| Peça | Onde | Observação |
|---|---|---|
| Servidor | Hostinger VPS KVM 2, Ubuntu 26.04 LTS, região Brasil | usuário `infinity` (sudo sem senha; não tem senha, só chave) |
| Domínio | `infinityled.com.br` (registro.br) → DNS no Cloudflare | `A @` e `CNAME www` com proxy; registros de proteção de e-mail (MX nulo, SPF `-all`, DMARC) **não** mexer até o Resend |
| Código | `/opt/infinity/app` (clone da `main` por deploy key **só leitura**) | segredos em `/opt/infinity/app/.env.production` (600, fora do git e da imagem) |
| Comandos | `/usr/local/bin/infinity-*` (instalados de `/opt/infinity/bin`) | §8 |
| Certificado | `/etc/ssl/infinity/origin.{key,pem}` | chave privada gerada no servidor (root, 600); Cloudflare Origin CA, 15 anos |

## 2. Endurecimento (`01-endurecer.sh`, `02-ssh-so-chave.sh`)
1. `01-endurecer.sh` (root): atualizações + `unattended-upgrades` (só segurança, sem reinício automático); fuso
   `America/Sao_Paulo` + NTP (V-28) e **reinício do cron** (ele guarda o fuso de quando subiu — sem isso os horários do cron
   ficam em UTC; achado na prova do cron em 23/10/2026); usuário `infinity` com a chave do root; `fail2ban` no SSH; `ufw` com 22 aberto e 80/443
   **só das faixas do Cloudflare** (`cloudflare-ips.sh`, revisado toda segunda 04:17 por cron com `PATH` completo — `ufw` e
   `nginx` ficam em `/usr/sbin`; lista estranha = mantém a anterior; falha = `/etc/infinity/ALERTA-cloudflare-ips` (pasta de
   root; os alertas do usuário de operação ficam em `/opt/infinity/alertas`, e root só os **lê**, arquivo comum, sem link), que diz
   em que ponto parou (nada mudado / firewall novo / nginx não recarregado) e aparece a
   quem entra por SSH, + syslog). Rodar o `01` de novo não troca as chaves do `infinity` pelas do root. O `fail2ban` 1.1 do Ubuntu
   26.04 já reconhece o `sshd-session` do OpenSSH novo.
   Os scripts ficam numa cópia em `/opt/infinity/bin` (root, fora do clone) e viram comandos com `instalar-comandos.sh` (§8).
2. **Provar numa conexão nova** que `ssh infinity@…` entra e que `sudo -n true` funciona.
3. `02-ssh-so-chave.sh`: `PermitRootLogin no`, sem senha nem teclado-interativo, `AllowUsers infinity` (em `00-infinity.conf`,
   lido antes do `50-cloud-init.conf`). Conferido em 23/10: root e senha recusados (`Permission denied (publickey)`).
- **Socorro** (trancou para fora): hPanel → VPS → redefinir a configuração do SSH / senha do root. Por isso o hPanel precisa de
  verificação em duas etapas: quem entra nele reabre o servidor.
- O terminal do navegador da Hostinger pode não funcionar depois do passo 3 (ele usa root/senha). O dono usa o PowerShell do PC.

## 3. Docker (`03-docker.sh`)
Repositório oficial `download.docker.com` (a chave é conferida pela impressão digital publicada). O script primeiro confere se o
repositório tem o codinome do Ubuntu; se não tiver, **para sem instalar nada** e a saída é reinstalar o VPS com Ubuntu 24.04
LTS pelo hPanel. Em 23/10/2026 o Ubuntu 26.04 (`resolute`) já tinha pacotes: Docker 29.9.2, Compose 5.6.1. Logs dos contêineres
limitados a 5 × 20 MB. Remove os pacotes `docker.io`/`containerd` da distribuição sem perguntar (feito para servidor novo).
O `unattended-upgrades` só aplica o repositório de segurança do Ubuntu: o Docker é atualizado à mão (`sudo apt-get update &&
sudo apt-get install --only-upgrade docker-ce docker-ce-cli containerd.io docker-compose-plugin`), uma vez por mês.

## 4. Código: deploy key só leitura
- Par ed25519 gerado **no servidor** (`~infinity/.ssh/github_deploy`; a privada nunca sai dele). Pública cadastrada em
  GitHub → Settings → Deploy keys como **"infinity-vps-producao (somente leitura)"**, sem escrita
  (impressão digital `SHA256:tbWRT+r9FnXt97Zr9HDT5mD7ddQsXOkiCSsLGs7D37g`). OK da coordenação em 23/10/2026.
- Chave de host do GitHub fixada pela impressão digital publicada; `StrictHostKeyChecking yes`.
- Conferido: `git push` com ela é recusado.
- **Revogar** (servidor perdido, trocado ou suspeito): GitHub → repositório → Settings → Deploy keys → *Delete* na linha acima
  (ou `gh repo deploy-key delete <id> --repo santosvillalta/Infinity`). Depois, no servidor novo, gerar outra e cadastrar.

## 5. HTTPS e porta (`04-certificado-csr.sh`, `05-proxy.sh`)
1. `04-certificado-csr.sh <dominio>`: chave ECDSA P-256 + CSR (`CN` e `SAN` = domínio e `*.domínio`). Só o CSR sai do servidor.
2. Dono, no Cloudflare: **SSL/TLS → Servidor de origem → Criar certificado → "Usar minha chave privada e CSR"** → cola o CSR,
   15 anos → copia o certificado (público) para `/etc/ssl/infinity/origin.pem`. **SSL/TLS → Visão geral → Completo (estrito)**;
   **Certificados de borda → Sempre usar HTTPS** e TLS mínimo 1.2. O Cloudflare só emite com a zona **Ativa** (servidores DNS
   do registro.br trocados para os do Cloudflare).
3. `05-proxy.sh <dominio>`: confere que o certificado é da chave do servidor, do emissor Cloudflare Origin CA, válido por mais
   de 30 dias e que cobre o domínio; grava a configuração do nginx e, se o `nginx -t` recusar, **volta os arquivos anteriores**:
   - host desconhecido → conexão fechada (`444` / handshake recusado);
   - `www` → raiz; HTTP → HTTPS;
   - `real_ip` só das faixas do Cloudflare; `X-Real-IP` e `X-Forwarded-For` **sobrescritos** com o IP real → app com
     `CLIENT_IP_SOURCE=x-real-ip` (R-01/R-52). A origem só aceita as faixas do Cloudflare — **de todos os clientes dele**, não só
     da nossa zona (ver §10 e §11: *Authenticated Origin Pulls* é condição da fase 3);
   - **fase 0**: senha de porta (HTTP Basic, usuário `infinity`) em tudo, menos `/api/health` (monitor externo; só diz se app e
     banco respondem; o proxy pede sempre a URI fixa `/api/health`, com limite de requisições), `GET` de `/email/*.png` (§10) e o
     `POST` exato do webhook do Mercado Pago (§10); `X-Robots-Tag: noindex, nofollow`
     e `/robots.txt` com `Disallow: /` servidos pelo nginx. Motivo: o nginx é a segunda camada; a primeira é a chave
     `SEARCH_INDEXING` do app (padrão `off` = `noindex, nofollow` e `Disallow: /`), que só se liga na abertura. A senha da porta não chega ao app (`Authorization` é apagado). Sem senha
     definida, ninguém entra. Os arquivos estáticos públicos (`/_next/static`) podem sair do cache do Cloudflare sem senha (é
     código público do site, sem dado).

## 6. `.env.production` (`06-env.sh`)
**`PICKUP_CODE_SECRET` (retirada expressa):** não é gerado por este passo. Gere uma vez, no servidor, com `openssl rand -base64 48`, antes de ligar a retirada. Não troque com retirada paga pendente: `pnpm ops:readiness` (linha `PICKUP_EXPRESS`) avisa (M-1 da revisão do #214).

Gerado **no servidor**, nunca sobrescrito: senha do Postgres (hex 32 bytes), `AUTH_SECRET` (48 bytes), `APP_ENCRYPTION_KEY`
(32 bytes) aleatórios e nunca impressos; `NODE_ENV=production`, `APP_ENV` vazio, `NEXT_PUBLIC_SITE_URL`/`AUTH_URL` =
`https://infinityled.com.br`, `CLIENT_IP_SOURCE=x-real-ip`; **Checkout Pro e cobrança direta desligados**,
`CUSTOMER_GOOGLE_SIGNIN=off`, segredos do dono e declarações vazios. Valores entre aspas simples (o compose não interpola `$`).
Sempre usar `--env-file .env.production` (o `infinity-compose` já faz): sem ele o compose não acha `POSTGRES_*` nem o domínio do build.

## 7. Subir e 1º administrador
```bash
infinity-compose build                              # ~10 min na 1ª vez
infinity-compose up -d db && infinity-compose run --rm migrate
infinity-compose up -d --no-build app worker backup
curl -s http://127.0.0.1:3000/api/health           # {"ok":true,...}
```
- 1º administrador: **o dono** roda `infinity-criar-admin` (§8) no PowerShell dele. O comando roda o seed idempotente
  (papéis, permissões, configurações `[CONFIGURAR_*]`, catálogo da planilha em **rascunho**, estoque zero) e cria o
  administrador com o `SEED_ADMIN_EMAIL` e uma senha aleatória de 24 caracteres que aparece **só na tela dele, uma vez** — não
  fica em arquivo, no `.env.production` nem em log (durante o seed, ~1 min, ela está no ambiente do contêiner). Se o
  administrador já existe, não mexe nem roda o seed. Depois: entrar no painel, trocar a senha e ligar a verificação em duas
  etapas (R-02). Feito em 23/10/2026.
- **Seed em produção — decisão do dono:** rodar o seed de novo (outro comando, à mão) reescreve nomes de categoria e o preço/
  estoque **externos** dos anúncios do Mercado Livre da planilha; preço e estoque do site nunca. Não rodar de novo sem combinar.
- Prontidão: `infinity-prontidao`. Na fase 0 é **esperado BLOCKED** pelo que falta ao dono (§12).

## 8. Comandos do dono (os valores não passam pelo chat)
**O que é garantido e o que não é.** A entrada escondida garante que o valor **não passa por chat, argumento de comando,
histórico nem log**, e que o técnico **não precisa** vê-lo. Ela **não** impede quem administra o servidor de vê-lo: o usuário
`infinity` tem `sudo` e está no grupo `docker`, então `cat .env.production`, `docker inspect` e `docker compose config` mostram
tudo — e a chave SSH desse usuário está hoje no PC do dono, sem frase-senha, usada pelo agente de implantação. O que reduz isso
(decisão do dono, depois da implantação):
1. **Tirar o acesso do agente:** gerar no PC do dono uma chave NOVA, com frase-senha, só dele; cadastrá-la no
   `authorized_keys` do `infinity`; apagar a linha da chave `infinity-vps-2026-10-23` e o arquivo `infinity_vps` do PC.
2. **`sudo` com senha** (o dono define uma senha para `infinity` e apaga `/etc/sudoers.d/90-infinity`).
3. **Girar os segredos que o dono pôs** enquanto o agente tinha acesso (Mercado Pago, Resend, Google, backup): gerar valores
   novos no painel de cada serviço e pô-los de novo com `infinity-segredo` (o `PLANO_DE_EMERGENCIA.md` tem o efeito de girar
   os segredos do app).

No PowerShell do PC do dono (a chave está em `C:\Users\<usuário>\.ssh\infinity_vps`; não há atalho `infinity-vps` configurado):
```powershell
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> sudo infinity-senha-porta
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-criar-admin
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo RESEND_API_KEY
```
**Instalar (ou reinstalar) os comandos** — de um commit da `main`; o instalador recusa se os scripts não forem idênticos
(sha256) aos do commit, se o commit não estiver na `origin/main` (`--antes-do-merge` só para ensaiar um PR, com aviso) ou se ele
for **anterior** ao já instalado (traria travas velhas); no fim confere as cópias em `/opt/infinity/bin` e os comandos instalados
contra o commit, e grava o commit em `/opt/infinity/bin/.commit`:
```bash
cd /opt/infinity/app && git fetch -q origin
D="$(mktemp -d)" && git archive origin/main scripts/deploy | tar -x -C "$D"
sudo bash "$D/scripts/deploy/instalar-comandos.sh" origin/main; rm -rf "$D"
```
Rodar depois de todo merge que mude `scripts/deploy/` — e **sempre depois do merge de um PR ensaiado com `--antes-do-merge`**
(o commit da `main` descende do ensaiado, então a reinstalação é aceita). O que é instalado vem do **conteúdo do commit** (via
`git show`), não da pasta de onde se roda. Instala também o cron que apaga os dumps (e `.parcial` órfãos) com 7 dias e
o aviso dos `ALERTA-*` de `/opt/infinity/alertas/` no login — que também aparecem na saída do `infinity-atualizar` e do
`infinity-prontidao`, porque `ssh … comando` não mostra o motd.

- `infinity-segredo NOME`: entrada escondida; só nomes de uma **lista fechada** (Mercado Pago, Resend, Google, backup, inclusive
  `BACKUP_TARGET` = `s3` ou `gdrive`; Melhor Envio: `ME_CLIENT_SECRET` e `ME_SANDBOX` = `true` ou `false` —
  [`GUIA_MELHOR_ENVIO.md`](GUIA_MELHOR_ENVIO.md)), comparados literalmente; recusa vazio, aspas simples e quebra de linha, valor que
  começa com `NOME=` e, no backup, chave pública, id da pasta e id do cliente fora do formato
  ([`GUIA_BACKUP_GOOGLE_DRIVE.md`](GUIA_BACKUP_GOOGLE_DRIVE.md)); mostra só o
  tamanho; troca a linha num arquivo novo 600 (apagado se interrompido) e oferece reiniciar.
- **Reiniciar depois de trocar uma variável À MÃO** (declaração, chave de ligar/desligar, linha apagada): use
  `infinity-compose up -d --no-build --no-deps app worker backup`. O serviço `db` também lê o `.env.production` (`env_file`): sem
  `--no-deps`, qualquer mudança no arquivo faz o compose **recriar o banco** junto (aconteceu em 30/10/2026, ao ligar o
  `CUSTOMER_GOOGLE_SIGNIN`; o banco volta, mas a loja fica fora mais tempo e conexões em andamento caem). `--no-deps` também não roda o
  `migrate` — certo para trocar uma variável, **errado depois de atualizar o código** (aí é o `infinity-atualizar`). Resíduo: o
  reinício que o próprio `infinity-segredo` e o `infinity-pagamento` oferecem ainda é sem `--no-deps` (troca nos scripts fica para um PR
  com testes); se o banco for recriado por eles, ele volta sozinho em segundos.
- `infinity-senha-porta`: 16+ caracteres; o servidor guarda só o resumo SHA-512.
- Chaves de ligar/desligar (`CHECKOUT_PRO_ENABLED`, `CUSTOMER_GOOGLE_SIGNIN`, `MP_EXPECTED_ENVIRONMENT`, `APP_ENV`) **não** estão
  na lista: ligam em passo próprio, revisado (homologação R-06; guia do Google).
- `infinity-pagamento estado|homologacao|producao|desligar` (`pagamento.sh`): o passo próprio do pagamento online. `producao`
  (digita `PRODUCAO-TESTE` sem `MP_HOMOLOGATED_AT`, `PRODUCAO` com ela; só a partir do desligado) confere antes a prontidão do Checkout Pro com o modo produção simulado; sem
  `MP_HOMOLOGATED_AT` exige a senha de porta e deixa o `ALERTA-pagamento-producao-teste` até o `desligar`. `homologacao` liga a
  compra-teste real com a loja fechada (`CHECKOUT_PRO_ENABLED='true'`, `MP_EXPECTED_ENVIRONMENT='homologation'`,
  `APP_ENV='homologation'`; exige token, segredo do webhook, conta esperada e a **senha de porta ativa** no nginx; deixa o
  `ALERTA-pagamento-homologacao`); `desligar` põe `CHECKOUT_PRO_ENABLED='false'`, `PAYMENT_DIRECT_CHARGE_ENABLED='false'` e
  `APP_ENV=''` (token, conta e ambiente esperado ficam, para acompanhar o que já estava em andamento). `estado` compara o
  arquivo com a loja rodando. Palavra de confirmação (`HOMOLOGAR`/`PRODUCAO-TESTE`/`PRODUCAO`/`DESLIGAR`), mesma trava do `infinity-atualizar`, registro
  em `/opt/infinity/pagamento.log`, falha fechada. `producao` existe desde o PR #152 (GUIA §10); `MP_HOMOLOGATED_AT` só vale no formato `AAAA-MM-DD` — outro
  valor não vazio é recusado na `abertura`, no `producao` e avisado no `estado` (conferência do #152, M-4). Roteiro do dono:
  [`GUIA_MERCADO_PAGO_PRODUCAO.md`](GUIA_MERCADO_PAGO_PRODUCAO.md) (§12: o desvio do roteiro isolado, por decisão do dono).
- Declarações (`FISCAL_*`, `BACKUP_RESTORE_PROVEN_AT`, `ALERTS_CONFIGURED_AT`) seguem os comandos próprios do projeto
  (`pnpm ops:fiscal-declare`, `ops:backup-proof`) — **agente nunca preenche declaração**.

## 9. Atualizar e voltar (rollback)
**Evidência de cada atualização** (`docs/evidence/<item>/servidor.log`): sem segredo, IP, e-mail de cliente nem **id de envio do
Resend**; com o commit de onde se saiu e o novo, e as datas **separadas**: "autorizado em" (a frase escrita do dono, no chat do
deploy) e "coletado em" (quando a saída foi tirada). Os scripts em `scripts/deploy/` não usam crase nem `$(…)` dentro de heredoc
não citado fora da lista do teste `config/__tests__/deploy-heredocs.test.ts` (o bash executaria ao gerar o arquivo).
```bash
infinity-atualizar                       # main mais recente
infinity-atualizar <commit>              # um commit específico
infinity-atualizar --conferir [<commit>] # SÓ confere (trava e banco certo) e sai antes do backup e do checkout
infinity-atualizar --conferir-dump <arquivo.dump> <commit>   # SÓ confere se o banco do dump roda com o código do commit
```
Rode dentro do `tmux` (`tmux new -s deploy`): se o SSH cair no meio, a atualização continua e `tmux attach -t deploy` volta a ela.

**Conferência depois de toda atualização (checklist):** `curl -s https://<domínio>/api/health` tem de dar 200 com `"db":"ok"` **e**
`"worker":"ok"` em até ~1 min depois do `infinity-atualizar` (o batimento do worker — RG-10/R-185, `ALERTAS_SEGURANCA_EMAIL.md` §10).
`"worker":"unknown"` só antes da 1ª versão com o batimento; `"worker":"stale"` = worker parado ou travado:
`infinity-compose ps worker` e `infinity-compose logs --tail 50 worker` antes de qualquer outra coisa. Na prontidão, o item
"Worker (tarefas automáticas) vivo" tem de estar PRONTO. O `/api/health` **puro** continua 200 com o worker parado (o `"worker":"stale"`
vem só no corpo), de propósito: ele é a trava do `HEALTHCHECK` do Docker, do `infinity-atualizar`, do `infinity-pagamento` e do
`05-proxy.sh`, que **seguem funcionando** com o worker parado (revisão do #186, ALTA-1). Só `/api/health?worker=1` (o do UptimeRobot) dá 503.

Ordem: mostra os `ALERTA-*` → trava (uma execução por vez — a mesma do reinício do `infinity-segredo` e do `infinity-criar-admin`)
→ o banco é tirado do **próprio `DATABASE_URL`** do app (uma única linha no formato que o `06-env.sh` escreve, host `db`, sem `?`,
usuário e banco simples; qualquer outra coisa **recusa**) e é **esse** usuário/banco que o `psql` da trava e o `pg_dump` usam →
**banco no ar, senão recusa** → confere as migrations (lista ilegível, vazia ou erro do `psql` recusa; migration que **falhou** no
banco recusa com código 3) → `pg_dump` em `/opt/infinity/backups/de-<commit em produção>-para-<commit novo>-<data>.dump`
(700/600; gravado como `.parcial` e só renomeado se o `pg_dump` terminar) **+ `….dump.migrations`**, a lista das migrations do
banco naquele momento → marca **`ALERTA-deploy-incompleto`** → checkout → build → migrations → subida → espera
`/api/health` → **o worker roda** (ao menos um `job.ok` depois da subida e nenhum erro de inicialização — motor do Prisma,
banco, `fatal`; um `job.error` comum, como provedor fora, só gera AVISO) → **a prontidão conecta no banco** pela imagem de
ferramentas (V-58: "site saudável com o worker parado" não passa calado; falha = etapa `worker`/`prontidao` no `deploys.log`,
marca mantida) → grava `/opt/infinity/em-producao` e apaga a marca. Falha em qualquer etapa (inclusive Ctrl+C) vai para
`/opt/infinity/deploys.log` com a **etapa**, e a mensagem diz se a loja já subiu com o código novo ou não. Enquanto a marca
existir, o servidor está "armado" (código no commit novo): o `infinity-segredo` não reinicia a loja, e o "commit em produção" do
próximo dump continua sendo o último que subiu. **Não há atalho sem backup**: a 1ª instalação foi feita à mão (§7). Os caminhos
de recusa e de falha são provados por `config/__tests__/deploy-atualizar.test.ts` (com `docker` falso, no CI) — **não se ensaia a
trava com o comando real em produção** (decisão da coordenação, 23/10/2026; use `--conferir`).

**Voltar não é só código.** As notas dos próprios `docs/rollback/*.down.sql` dizem que o código anterior sobre o schema novo pode
**expor dados** (conversas da loja na conta errada — `20261028170000`; pedido de titular anonimizado reaberto pelo cookie —
`20261028200000`) ou **agir errado em estorno** (`20261010120000`); e o `config/env.ts` proíbe voltar para antes do SEC-01. Por
isso o `infinity-atualizar <commit>` lê as migrations **aplicadas no banco** e **RECUSA** (código 3) se o commit-alvo não tiver
alguma, listando os `down.sql` necessários. A trava olha só **migrations**: proibições sem migration (como a do SEC-01, que
não tem schema próprio) continuam sendo responsabilidade de quem escolhe o commit. Ensaio do código 3 no servidor (e o incidente
do 1º ensaio): [`docs/evidence/deploy-fase0/ensaio-trava-volta.log`](../evidence/deploy-fase0/ensaio-trava-volta.log). Caminhos,
nesta ordem de preferência:
1. **Para a frente:** corrigir o defeito num commit novo (revisado) e atualizar. É o caminho normal.
2. **Restaurar** um banco e voltar o código a um commit `<C>`, com revisão (pedido pago, estorno e cadastro feitos depois do dump
   somem do banco restaurado e precisam ser reconciliados com o Mercado Pago). Passo a passo:
   1. Pré-checagem (dump local `de-<A>-para-<B>-…`): `infinity-atualizar --conferir-dump /opt/infinity/backups/<arquivo>.dump <C>`
      tem de dizer "conferido". O **nome** do dump diz de onde se saiu, mas o que vale é a **lista** `….dump.migrations`: depois
      de uma atualização que falhou na subida, o banco do dump já pode estar no schema de `<B>`, e voltar para `<A>` seria o
      mesmo risco que a trava evita (recusa com código 3 e os `down.sql`). Sem o `.migrations`, ou com o backup do R-04 (que
      não grava essa lista), **pule** a pré-checagem — o passo 4 é a checagem que vale.
   2. `infinity-compose stop app worker backup`; restaurar num banco NOVO do mesmo Postgres (`scripts/ops/restore.sh` ou
      `pnpm ops:backup-restore` do R-04) e conferir as contagens.
   3. Trocar a linha do `DATABASE_URL` no `.env.production` para o banco restaurado, **no mesmo formato e numa linha só**
      (`DATABASE_URL='postgresql://<usuário>:<senha>@db:5432/<banco>'`; nada de `?`, segunda linha ou variável `PG*`).
   4. `infinity-atualizar <C>`: a trava agora lê o banco **restaurado** (o do `DATABASE_URL`) e recusa se ele tiver migration
      que `<C>` não conhece; se passar, faz o backup dele, o checkout de `<C>`, o build e sobe — e grava `em-producao`.
3. **`down.sql`** na ordem inversa, cada um com o **ensaio** que ele próprio pede (banco `_test` descartável primeiro), parando
   `app worker backup` antes — e só então voltar o código. Migration **sem** `down.sql` não volta: só para a frente.
- **Fase 0 inteira** (não há dado de cliente): recriar o ambiente — `infinity-compose down` (sem `-v`, os volumes ficam) e subir
  de novo; apagar volumes só com confirmação do dono.
- **Dumps `de-*-para-*`:** têm dado pessoal e ficam no mesmo disco da `APP_ENCRYPTION_KEY`; são apagados com **7 dias**
  (`-mmin +10080`, cron diário `infinity-limpa-dumps` e a cada atualização; no máximo 10). A anonimização/exclusão do titular (R-08) não os alcança — por
  isso o prazo curto. Para voltar mais que 7 dias, o backup é o R-04.

## 10. Abrir ao público (fase 3 — não fazer antes)
**Configurações do Cloudflare que quebram o Next.js (manter DESLIGADAS):** o Cloudflare só pode repassar o HTML, nunca
reescrevê-lo — o React compara o HTML com o payload do servidor e, se não bater, refaz a tela.
- **Ofuscação de endereço de e-mail** (Scrape Shield; vem LIGADA no plano Free): troca todo e-mail visível por
  `/cdn-cgi/l/email-protection`. Em 24/10/2026 fez a linha de `/admin/orcamentos` (que mostra o e-mail do cliente) aparecer e
  sumir logo depois; dados e consulta estavam certos. Desligada pelo dono na zona toda.
- **Rocket Loader** (Velocidade → Otimização): reescreve os `<script>` e quebra a hidratação.
- **Outros recursos que mexem no HTML ou nos scripts** (lista não exaustiva; na dúvida, ficam desligados e testados): *Auto Minify*
  (HTML/JS/CSS, onde ainda existir no plano), *Mirage*, *Server-side Excludes* (Scrape Shield), a injeção automática do *Web Analytics* e do
  *Zaraz*, e qualquer regra de transformação ou Worker que reescreva HTML. Depois de **cada** mudança no Cloudflare, abra uma tela com e-mail
  visível (V-61; skill `infinity-secure-change` §3.1 e "Checagem de produção" do `LAUNCH_READINESS.md`).
- Conferência: na página, Ctrl+U e procurar `email-protection` e `rocket-loader` — nenhum dos dois pode aparecer.

**Condição antes de abrir (pagamento) — revisão do #152, A-1:**
- `infinity-pagamento estado` tem de dizer **DESLIGADO**, ou **PRODUÇÃO com `MP_HOMOLOGATED_AT` preenchido**, no arquivo E na
  loja rodando.
- Não pode haver **nenhum** `ALERTA-pagamento-*`.
- A homologação, e a produção sem a data, vendem com a loja fechada só para a compra-teste
  ([`GUIA_MERCADO_PAGO_PRODUCAO.md`](GUIA_MERCADO_PAGO_PRODUCAO.md) §10 e §12.4).
- **Barrado no código:** o `05-proxy.sh` roda `infinity-pagamento abertura` com o site gerado, antes do `nginx -t`. Site sem a
  senha de porta com o pagamento fora dessas condições ⇒ recusa e volta os arquivos anteriores.

**Condição antes de abrir:** ligar o *Authenticated Origin Pulls* com **certificado próprio da zona** (Cloudflare → SSL/TLS →
Servidor de origem → mTLS por zona; nginx com `ssl_client_certificate` + `ssl_verify_client on`). Sem isso, qualquer cliente do
Cloudflare pode apontar um domínio dele para este IP e, trocando Host/SNI com *Origin Rules*, falar com o app sem passar pelo
WAF e pelos limites da nossa zona (o certificado *global* do Cloudflare não resolve: é o mesmo para todos os clientes). Na fase
0 a senha de porta cobre isso. Registrado no [`NEXT_STEPS.md`](../00-comece-aqui/NEXT_STEPS.md) (fase 3).

**Como abrir (sem editar script):**
1. **Gerar o certificado do AOP.** O dono roda `sudo bash /opt/infinity/bin/aop-certificado.sh` (`ssh -t`).
   - Grava só a CA, em `/etc/ssl/infinity/aop-ca.pem`.
   - Mostra o certificado e a chave do cliente (folha, clientAuth) uma vez, na tela dele.
2. **Subir no Cloudflare:** SSL/TLS → Servidor de origem → Authenticated Origin Pulls.
   - Na seção **Zone-level**: **Upload certificate** com o certificado e a chave.
   - Ligar a chave **da seção Zone-level** e conferir o certificado como **Active**. Esperar 1–2 minutos antes do passo 3.
   - **NUNCA** usar só a chave global. Ela apresenta o certificado COMPARTILHADO do Cloudflare: com a nossa CA no nginx, todo
     o site responde 400, inclusive o webhook do Mercado Pago e o `/api/health`.
   - O Cloudflare só aceita certificado folha no upload. Se o dono colar a CA por engano, o upload falha: rodar o script de
     novo.
3. **Ligar o AOP com a loja ainda fechada:** `sudo bash /opt/infinity/bin/05-proxy.sh <domínio>`.
   - Com a CA presente, o `nginx-fase.sh --aop` exige o certificado de cliente.
   - **Depois do reload, o próprio script confere `https://<domínio>/api/health` pelo Cloudflare.** Se falhar, ele volta os
     arquivos anteriores e recarrega.
   - Incidente de 26/10/2026: logo depois do reload, os workers ANTIGOS do nginx ainda atendiam e a conferência passou com
     o site já caído. Agora o script espera 10 s (fixo) e exige 3 acertos SEGUIDOS (5 s entre eles, até 6 rodadas, cada
     consulta com teto de 5 s): `/api/health` = 200 E `GET /api/webhooks/mercadopago` = 403 (o nginx só aceita POST ali: 403
     **junto com o `/api/health` = 200** = chegou ao site — um 403 sozinho pode ser desafio do Cloudflare; 400 = o Cloudflare não
     mandou o certificado do AOP). Os códigos de cada rodada ruim aparecem na tela. Mesmo assim, depois de 30 s, confira o
     passo 4 (**no servidor**) e, de fora, o site e o webhook.
   - Volta atrás manual (se o site cair depois do script): é o **passo 7**. Atenção: sem `--aberto`, o site volta **FECHADO**
     (fase 0, senha de porta) — direção segura; para reabrir, depois de resolver, rode o passo 5.
4. **Provar o AOP, NO SERVIDOR** (de fora o firewall só deixa o Cloudflare chegar à 443, e o curl dá timeout):
   `curl -sk --resolve <domínio>:443:127.0.0.1 https://<domínio>/api/health -o /dev/null -w '%{http_code}'`
   tem de dar **400** (nginx: "No required SSL certificate was sent"); sem AOP dá 200.
   - `curl https://<IP>` com cabeçalho `Host` **não** prova nada: sem SNI, ele cai no `ssl_reject_handshake` desde a fase 0.
5. **Abertura:** `sudo bash /opt/infinity/bin/05-proxy.sh <domínio> --aberto`.
   - O `nginx-fase.sh --aberto` tira a FASE 0: `auth_basic` do `location /`, `X-Robots-Tag` e `/robots.txt` fixo.
   - Ele só aceita junto com o AOP. Depois, o `pagamento.sh abertura` confere o pagamento.
6. **Voltar a fechar:** rodar o `05-proxy.sh <domínio>` sem `--aberto`.
   - Sem rede para baixar as faixas do Cloudflare, ele segue com a lista já aplicada.
7. **Desligar o AOP no servidor** (ex.: o site caiu com o AOP): `sudo mv /etc/ssl/infinity/aop-ca.pem
   /etc/ssl/infinity/aop-ca.pem.desligado` e rodar o `05-proxy.sh <domínio>` de novo. Depois, o dono pode desligar a chave
   Zone-level no Cloudflare.
8. **Botão de pânico, sem rede e sem script:** `sudo systemctl stop nginx` (o técnico; o usuário `infinity` tem `sudo`).
   - Nada responde nas portas 80/443: o Cloudflare mostra o erro 521.
   - É pior que fechado, mas nunca aberto.
   - Volta: rodar o `05-proxy.sh <domínio>` (sem `--aberto`, ele volta FECHADO) e `sudo systemctl start nginx`.
   - Revisão do #155 (N-1): numa rodada sem `--aberto`, a conferência pós-reload nunca volta para um site anterior ABERTO.
   - Pausar o Cloudflare **não** serve: expõe o IP.
Para abrir ao Google: no `.env.production`, `SEARCH_INDEXING=on` (o padrão é `off`; **ligar só na abertura**), recriar só o app e conferir
`robots.txt`, `meta robots` e `sitemap.xml` — roteiro e conferências do gate G-SEO em [`SEO.md`](../03-funcionalidades/SEO.md) §3 e em
`LAUNCH_READINESS.md`. Voltar atrás: `SEARCH_INDEXING=off` e recriar o app.

**Homologação do Mercado Pago (ainda na fase 0, R-06)** — o webhook precisa chegar sem a senha de porta. O bloco do
`05-proxy.sh` está **ligado** desde o PR do [`GUIA_MERCADO_PAGO_PRODUCAO.md`](GUIA_MERCADO_PAGO_PRODUCAO.md) (vale quando o
script roda de novo no servidor): `location = /api/webhooks/mercadopago`, **só POST** (`limit_except POST { deny all; }`),
`auth_basic off`, `limit_req`, corpo de no máximo 64 KB e `proxy_pass` para a **URI fixa** da rota (os parâmetros
`?data.id=…&type=…` seguem, o caminho não). Prova (variações de caminho, métodos, corpo grande, limite):
[`docs/evidence/mercadopago-homologacao/nginx-teste.log`](../evidence/mercadopago-homologacao/nginx-teste.log). O app recusa
sem `MP_WEBHOOK_SECRET`, confere a assinatura e consulta o pagamento no Mercado Pago antes de qualquer efeito. Ligar o
pagamento é outro passo (`infinity-pagamento`, §8). **No Cloudflare**, a
proteção contra robôs e o WAF podem barrar as notificações do Mercado Pago (servidor, sem navegador):
- criar em **Segurança → WAF → Regras personalizadas** uma regra **"Ignorar"** (*Skip*) para `URI Path` igual a
  `/api/webhooks/mercadopago` **e** método `POST`, pulando as regras gerenciadas, o *Browser Integrity Check* e o *Security Level*
  — só para essa rota; **nunca** uma regra ampla de "Permitir" por IP;
- **no plano Free, o *Bot Fight Mode* não pode ser pulado por regra** (só o *Super Bot Fight Mode*, dos planos pagos): se ele
  barrar o Mercado Pago, **desligar o Bot Fight Mode** (Segurança → Bots) durante a homologação e anotar a data para religar;
- conferir no painel do Mercado Pago (notificações) que a entrega chega com 200.

**Imagens dos e-mails fora da senha de porta (fase 0, desde 24/10/2026):** o logo dos e-mails (`/email/infinity-mark.png`) é
buscado pelo proxy de imagens do Gmail/Outlook, que não tem a senha de porta — com ela, o e-mail chegava com "?" no lugar do
logo. O `05-proxy.sh` libera **só** `GET`/`HEAD` de **PNG** direto em `/email/` (`^/email/[A-Za-z0-9._-]+\.png\z`, sem
subpasta; `\z` e não `$`, que no PCRE aceitaria um `%0a` no fim), com limite de requisições e URI fixa no proxy; tudo o mais
continua fechado. Em `public/email/` só pode haver PNG de verdade (teste `config/__tests__/r112-email-publico.test.ts`) — hoje, só
a marca da loja, pública de todo jeito. Prova (casos `%0a`, `//`, `;`, dupla codificação, `/EMAIL/`, HEAD, POST):
[`docs/evidence/email-imagens/nginx-teste.log`](../evidence/email-imagens/nginx-teste.log). Ao abrir a loja (fase 3) o bloco
continua valendo, sem efeito.

**No dia de aplicar no servidor** (depois do merge, com o OK escrito do dono):
1. reinstalar os comandos da `main` (§8) e rodar `sudo bash /opt/infinity/bin/05-proxy.sh <domínio>` (volta os arquivos se o
   `nginx -t` recusar);
2. conferir: `curl -I https://<domínio>/email/infinity-mark.png` → 200 e `curl -I https://<domínio>/` → 401;
3. **limpar o cache do Cloudflare** dessa URL (Caching → Configuração → Limpar cache → URL personalizada), senão a borda segue
   servindo o 401 guardado;
4. mandar um e-mail de teste para uma conta **Gmail** e uma **Outlook** e conferir o logo;
5. se o logo ainda não vier, ver em Segurança → Eventos se o **Bot Fight Mode** barrou o proxy de imagens; no plano Free ele não
   pode ser pulado por regra (ver acima) — a saída é uma regra *Skip* das regras gerenciadas/Browser Integrity Check **só para
   `/email/*`** e, se for o Bot Fight Mode, decidir com o dono desligá-lo.

## 11. Riscos residuais e pendências técnicas
| Item | Estado |
|---|---|
| ~~**Prisma sem motor no estágio `tools`**~~ **resolvido** (#105; aplicado no servidor em 23/10/2026 na `main` `47a76cf`, contorno removido, 14 jobs `job.ok`; o `infinity-atualizar` agora confere o worker — V-58). Histórico: (worker, backup, seed, prontidão): o `deps` gerava o cliente sem openssl (motor 1.1.x) e o `tools` tinha libssl3 (motor 3.0.x esperado) | era **contorno só no servidor** (`PRISMA_QUERY_ENGINE_LIBRARY` no `.env.production` aponta para o mesmo motor 1.1.x que o app usa; todos os jobs `job.ok` depois). Correção no `Dockerfile` (openssl antes do `prisma generate`) em PR próprio, com revisão; ao entrar, apagar a linha do contorno e rodar o `infinity-atualizar` na MESMA sessão, nessa ordem ([`R-141_PRISMA_MOTOR_IMAGEM.md`](R-141_PRISMA_MOTOR_IMAGEM.md)) |
| Chave SSH do PC do dono sem frase-senha (o agente a usa sem interação) | quem usar o Windows logado do dono entra no servidor; PC com senha e bloqueado; §8 item 1 (chave nova só do dono, apagar a do agente) — **decisão do dono** |
| `sudo` sem senha + grupo `docker` para `infinity` | quem tem a chave lê todos os segredos (§8); `sudo` com senha e giro dos segredos depois — **decisão do dono** |
| Outro cliente do Cloudflare pode apontar o domínio dele para este IP | nginx recusa host desconhecido, mas Host/SNI trocado por *Origin Rules* passa; fase 0: senha de porta; **condição da fase 3**: *Authenticated Origin Pulls* por zona (§10) |
| Senha de porta por HTTP Basic | `fail2ban` não ajuda (as conexões vêm do Cloudflare; rodízio de IPv6); limite de 20 req/s por IP real no nginx; senha de 16+ escolhida pelo dono; melhoria: Cloudflare Access ou regra de 401 no WAF |
| Dumps `de-*-para-*` no mesmo disco, com dado pessoal | só para voltar uma atualização; apagados com 7 dias (§9); o backup de verdade é o R-04 (fora do servidor) |
| Faixas do Cloudflare desatualizadas | cron semanal com `PATH` completo, provado no servidor em 23/10/2026; falha deixa ALERTA no login por SSH e no syslog (não manda e-mail: alertas por e-mail são o R-23) |
| Deploy de `origin/main` sem conferir assinatura | quem controla a `main` controla a produção: proteção do `main` (check `verify` obrigatório) é o controle; a deploy key é só leitura |
| Docker fora do `unattended-upgrades` | atualização mensal à mão (§3) |


Os resíduos acima estão no `RISK_REGISTER` como **R-142**.

**Decisões do dono ao fim da instalação** (a coordenação leva, com recomendação):

| Decisão | Se SIM — o que muda | Se NÃO — o que fica |
|---|---|---|
| **A. Chave de acesso só do dono** (gerar no PC dele uma chave nova, **com frase-senha**, cadastrá-la e apagar a `infinity-vps-2026-10-23` do servidor e o arquivo `infinity_vps` do PC) | o agente de implantação perde o acesso; o dono digita a frase-senha a cada comando (ou uma vez por sessão, com o agente SSH do Windows); para um técnico voltar a mexer, o dono cadastra uma chave temporária e a apaga depois | qualquer sessão do Claude no PC do dono, e quem usar o Windows logado, entra no servidor com poder de administrador |
| **B. `sudo` com senha** (definir senha para `infinity` e apagar `/etc/sudoers.d/90-infinity`) | um roubo só da chave SSH não vira administrador **sem a senha** — mas o grupo `docker` ainda dá poder de root; para valer de verdade, tirar `infinity` do grupo `docker` e rodar o `infinity-compose` com `sudo` | quem tem a chave é root direto |
| **C. Girar os segredos** postos enquanto o agente tinha acesso (Mercado Pago, Resend, Google, backup) | gerar valores novos no painel de cada serviço e pô-los com `infinity-segredo`; os antigos deixam de valer | os valores que o agente **poderia** ter lido continuam válidos |

Recomendação técnica: **A e C ao terminar a implantação** (baratas e fecham o acesso do agente); **B** junto com A se o dono
aceitar digitar uma senha a mais nas atualizações.

## 12. O que falta ao dono (fase 0)
1. ~~Trocar os servidores DNS no registro.br para os do Cloudflare (zona ativa) → certificado de origem → "Full (strict)".~~ Feito em 23/10/2026.
2. ~~Escolher a senha da porta (`infinity-senha-porta`).~~ Feito em 23/10/2026.
3. Criar o administrador (`infinity-criar-admin`) ✔, ligar as duas etapas ✔ (23/10/2026) e **trocar a senha inicial** (pendente).
4. **Monitor externo do `/api/health`** (G-OBSERVABILITY, R-23), conta **do dono** num serviço grátis (UptimeRobot ou parecido):
   monitor HTTP(s) de `https://infinityled.com.br/api/health` a cada 5 minutos, alerta por e-mail ao dono. O `/api/health` fica
   fora da senha de porta (conferido: 200 sem senha) e devolve 503 se o banco cair. **Desde o RG-10 (R-185), o endereço do monitor é
   `https://infinityled.com.br/api/health?worker=1`** (trocar no UptimeRobot depois do deploy do #186): esse dá 503 também se o
   **worker** parar de bater há mais de `WORKER_HEARTBEAT_MAX_MINUTES` (padrão 20), então o monitor pega app, banco **e** worker — o
   único aviso que sai com o worker morto (os alertas por e-mail da loja saem dele). O `/api/health` puro fica para os scripts. Motivo:
   em 23/10/2026 o VPS foi desligado duas vezes pela Hostinger (cortes às 15:30 e 15:59, de volta às 17:47), e ninguém seria
   avisado. Anotar a data em que o monitor foi criado; ele é uma das peças do `ALERTS_CONFIGURED_AT`, não todas.
5. Painel → Empresa: razão social, CNPJ, endereço, CEP de origem, e-mails de contato, avisos de venda e alertas de segurança;
   políticas (privacidade, trocas, envio).
6. Resend com domínio verificado (SPF/DKIM/DMARC — mexe nos registros de e-mail do Cloudflare, com o técnico) → `RESEND_API_KEY`.
7. Backup fora do servidor (R-04): destino, chave pública, teste de restauração, declarações.
8. Mercado Pago (homologação R-06: [`GUIA_MERCADO_PAGO_PRODUCAO.md`](GUIA_MERCADO_PAGO_PRODUCAO.md)), nota fiscal (`ops:fiscal-declare`), alertas (R-23), Google (opcional, guia próprio).

## Análise de impacto e rollback desta mudança
- **Repositório:** só documentação e scripts em `scripts/deploy/` (nenhum código da loja, schema, migration ou teste muda).
- **Servidor:** novo, sem cliente nem pedido; pagamento online desligado; site fechado por senha e sem indexação.
- **Cenários da regra do dono:** sem cobrança, estorno ou estoque envolvidos (Checkout Pro desligado; nenhum produto ativo).
  Acesso de outra pessoa: SSH só por chave; origem só pelo Cloudflare; porta com senha; painel com senha forte + 2FA a ligar.
  Provedor fora: Cloudflare fora = site fora (sem bypass para a origem, de propósito).
- **Rollback:** §9 (código e banco) e §2 (acesso). Desfazer a instalação inteira = reinstalar o VPS pelo hPanel e revogar a
  deploy key (§4).
