# Guia do dono — ligar o backup no Google Drive (passo a passo)

> [Índice da documentação](../README.md) › **Lançamento** · como funciona por dentro: [`R-04_BACKUP_FORA_DO_PC.md`](R-04_BACKUP_FORA_DO_PC.md) (§13) · Manual: [capítulo 10](MANUAL_DO_DONO.md#10-backup-fora-do-computador-cópia-de-segurança)

> Para quem: **Eduardo** (dono). Linguagem simples. Cerca de **1 hora** na primeira vez (Partes 1 a 6) e mais **30 minutos** para a
> prova de restauração (Parte 7), que pode ser no dia seguinte. Escrito em 30/10/2026 e conferido no código; os nomes das telas do
> Google mudam de vez em quando — se alguma estiver diferente, procure o nome mais parecido e, na dúvida, **pare** e peça ajuda.

**O que você ganha.** Toda madrugada (a partir das 3h) o servidor junta o banco da loja e as fotos e documentos dos clientes, **tranca**
tudo com a **sua chave** e manda para uma pasta do **seu** Google Drive. O servidor consegue trancar, mas **não consegue abrir**: só você
abre, com o **arquivo da chave** e a **senha**.

**O limite (você aceitou em 26/10).** O Google Drive não tem "bloqueio de cópia": quem invadir o servidor consegue apagar as cópias que
o sistema criou. Por isso a tela de prontidão fica em **aviso** (amarelo), não em verde. Mesmo assim, é muito melhor do que hoje.

## Regras de ouro (leia antes)
1. **Nada disto vai para o chat** — nem para o Claude, nem para a coordenação, nem por foto: a senha da chave, a chave secreta do
   Google, o código de autorização (o "token") e o número da pasta. Você copia de uma tela e cola **direto** no servidor.
2. **Rode os comandos na SUA janela do PowerShell**, não peça ao Claude para rodar: a senha e o token aparecem na tela.
3. **Arquivo da chave em 2 lugares, senha no gerenciador de senhas.** Sem o arquivo **e** a senha, nenhuma cópia abre — nem para você.

## Antes de começar (confira)
- [ ] A coordenação avisou que a versão com este guia está **na `main`** e que a pasta do projeto no seu PC foi **atualizada**
      (o comando da Parte 3 precisa dela) e que os **comandos do servidor** foram reinstalados (a Parte 4 precisa deles).
- [ ] **Dois pendrives** (ou um pendrive e um HD externo). Vamos chamar de **pendrive 1** e **pendrive 2**.
- [ ] Seu **gerenciador de senhas** aberto (o do Google, do navegador, ou outro). Se for o do Google — a mesma conta dos backups —,
      anote a senha **também** num papel guardado em casa, **longe** dos pendrives.
- [ ] A sua conta Google com **verificação em duas etapas** ligada (quem entra nela vê as cópias trancadas).
- [ ] O **Docker Desktop** aberto (só para a Parte 7).

## Parte 1 — No Google Cloud: criar o "aplicativo" do backup (você faz, ~20 min)
1. Entre em [console.cloud.google.com](https://console.cloud.google.com) com a **sua** conta Google. Aceite os termos, se pedir.
2. **Crie um projeto só para o backup:** no topo, clique no seletor de projetos → **Novo projeto** → nome `Infinity Backup` →
   **Criar** → selecione o projeto criado (o nome dele aparece no topo). Se pedir **cartão de crédito**, **pare**: isto não é cobrado.
3. **Ative a API do Drive:** menu ☰ → **APIs e serviços** → **Biblioteca** → busque `Google Drive API` → clique nela → **Ativar**.
   (Sem isto, a Parte 3 avisa: "a API do Google Drive não está ativada".)
4. **Abra o "Google Auth Platform"** (menu ☰ → *Google Auth Platform*) e clique em **Começar**:
   - **Nome do app:** `Infinity Backup`; **e-mail de suporte:** o seu;
   - **Público:** **Externo**;
   - **Contato:** o seu e-mail; aceite a política do Google; **Criar**.
   - Em **Marca** (*Branding*), **não envie logotipo** (faria o Google pedir uma verificação demorada).
5. **Acesso a dados** (*Data access*) → **Adicionar ou remover escopos** → no filtro, digite `drive.file` → marque **só**
   `.../auth/drive.file` ("ver, editar, criar e excluir **apenas os arquivos específicos** do Google Drive que você usa com este app")
   → **Atualizar** → **Salvar**. **Não marque nenhum outro**: o servidor recusa autorização com acesso ao Drive inteiro.
6. **Complete a Marca (*Branding*)** — sem isto o botão "Publicar app" fica cinza, com o aviso "conclua a configuração na página de
   branding" (visto no primeiro uso, 30/10/2026). Menu da esquerda → **Branding**, preencha e **Salvar**:
   - **Página inicial do app:** `https://<seu-site>` (a loja; ex.: `https://www.loja-exemplo.com.br`);
   - **Link da Política de Privacidade:** `https://<seu-site>/institucional/privacidade`;
   - **Termos de Serviço:** em branco; **logotipo:** não envie;
   - **Domínios autorizados** → **Adicionar domínio:** o domínio da loja, sem `https://` e sem `www`.
7. **Publique o app:** **Público** (*Audience*) → **Publicar o app** → confirme. O estado tem de ficar **"Em produção"**.
   **Por quê:** em "Em teste" o Google faz a autorização **vencer em 7 dias** e o backup para sozinho na semana seguinte.
8. **Crie o cliente:** **Clientes** → **Criar cliente** → **Tipo de aplicativo:** **App para computador** → **Nome:** `Backup no PC`
   → **Criar**.
9. Aparece uma janela com o **ID do cliente** (termina em `.apps.googleusercontent.com`) e a **chave secreta** (começa com `GOCSPX-`).
   A chave secreta pode **não** aparecer de novo: copie as duas para o seu **gerenciador de senhas** agora (um item chamado
   "Infinity Backup — Google Cloud"). **Não** baixe o arquivo JSON para a pasta Downloads (se baixar, apague depois e esvazie a lixeira).
   **Perdeu a chave secreta?** **Clientes** → abra `Backup no PC` → **Chaves secretas do cliente** → **Adicionar chave secreta**
   (aparece uma nova `GOCSPX-…`, também uma vez só); a antiga, se não foi usada, pode ir para a lixeira.

## Parte 2 — No seu PC: gerar a chave do backup (você faz, ~5 min)
1. Ponha o **pendrive 1** no PC. Abra o **Explorador de Arquivos** → **Este Computador** e veja a **letra** dele (por exemplo `E:`).
2. Abra o **PowerShell**: tecla **Windows** → digite `PowerShell` → **Enter**.
3. Entre na pasta do projeto (a coordenação diz qual é; algo como `C:\Users\<você>\...\infinity-store`):
   ```powershell
   cd "<pasta do projeto>"
   ```
4. Gere a chave **direto no pendrive** (troque `E:` pela letra do seu):
   ```powershell
   pnpm ops:backup-keygen E:\infinity-backup
   ```
   O comando recusa gravar dentro da pasta do projeto (de lá a chave poderia ir parar no GitHub) e nunca grava por cima de outro arquivo.
5. A tela mostra 3 coisas:
   - `Arquivo da chave PRIVADA gravado: E:\infinity-backup.chave-backup`;
   - `SENHA DA CHAVE (...)`: **copie agora** para o gerenciador de senhas (item "Infinity Backup — senha da chave"). **Ela não aparece de
     novo.** Confira que colou certo (sem espaço no começo nem no fim);
   - `Chave PÚBLICA (BACKUP_PUBLIC_KEY)` e, **na linha de baixo**, uma linha que começa com `infbk1pub:`. Esta **não** é segredo
     (ela só tranca, não abre). Deixe a janela aberta: você vai colá-la na Parte 4.
6. **Copie o arquivo `infinity-backup.chave-backup` para o pendrive 2** (arrastar no Explorador). Guarde os dois pendrives em lugares
   diferentes, **nunca** junto com o papel da senha. Não guarde o arquivo da chave no Google Drive, no e-mail nem no servidor.

## Parte 3 — No seu PC: autorizar o Drive e criar a pasta (você faz, ~5 min)
Na **mesma** janela do PowerShell (ainda na pasta do projeto):
```powershell
pnpm ops:backup-gdrive-auth
```
1. "Cole o ID do cliente": cole o **ID** da Parte 1 (botão direito do mouse cola) → **Enter**.
2. "Cole a chave secreta do cliente": cole a **chave secreta** (`GOCSPX-…`). **Não aparece nada na tela — é normal.** → **Enter**.
3. O comando mostra um endereço comprido (`https://accounts.google.com/...`). Segure **Ctrl** e clique nele (ou copie e cole no
   navegador).
4. No navegador, entre na **sua** conta Google. A tela mostra "Infinity Backup quer acessar sua Conta do Google" com a permissão de
   **apenas os arquivos que você usa com este app** → **Continuar**. Se aparecer "O Google não verificou este app", é o seu próprio app:
   **Avançado** → **Acessar Infinity Backup**. Se a tela pedir acesso ao **Drive inteiro**, **pare** (a Parte 1, passo 5, ficou errada).
5. O navegador diz "Autorizado. Pode fechar esta janela". Volte ao PowerShell. Ele mostra:
   - "Pasta "Infinity - backups (não apague)" criada no seu Google Drive" — **não apague essa pasta nem a mude de lugar**. Ela tem de ser
     esta, criada pelo comando: uma pasta feita por você no site do Drive o sistema **não enxerga**;
   - `BACKUP_GDRIVE_REFRESH_TOKEN` e, na linha de baixo, o código (começa com `1//`);
   - `BACKUP_GDRIVE_FOLDER_ID` e, na linha de baixo, o número da pasta.
   Deixe a janela aberta para a Parte 4.

Se der erro: "tempo esgotado" → rode de novo; "escopo diferente de drive.file" → refaça a Parte 1, passo 5; "a API do Google Drive não
está ativada" → Parte 1, passo 3. Rodar de novo é seguro (pode sobrar uma pasta vazia no Drive; mande-a para a lixeira).

## Parte 4 — Colar no servidor (você faz, ~10 min)
Abra **outra** janela do PowerShell (Windows → `PowerShell`), para não perder a primeira. Um comando por vez. Em cada um o servidor
pergunta o valor: você **seleciona a linha na primeira janela** com o mouse, aperta **Ctrl+C**, volta e cola com o **botão direito**
(não aparece nada) → **Enter**. Quando perguntar **"Reiniciar a loja agora?"**, responda **n** nos cinco.

| # | Comando (troque `<IP do servidor>`; a coordenação informa) | O que colar |
|---|---|---|
| 1 | `ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo BACKUP_PUBLIC_KEY` | a linha `infbk1pub:…` (Parte 2) |
| 2 | `ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo BACKUP_GDRIVE_CLIENT_ID` | o ID do cliente (Parte 1) |
| 3 | `ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo BACKUP_GDRIVE_CLIENT_SECRET` | a chave secreta `GOCSPX-…` (Parte 1) |
| 4 | `ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo BACKUP_GDRIVE_REFRESH_TOKEN` | o código `1//…` (Parte 3) |
| 5 | `ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo BACKUP_GDRIVE_FOLDER_ID` | o número da pasta (Parte 3) |

- Cada um responde `NOME definido (N caracteres). Valor não exibido.` Se responder "**cole só o valor**", você copiou junto o
  `NOME=` do começo; se disser que o formato está errado, copiou a linha errada — **nada mudou**, é só repetir aquele comando.
- **Cuidado com a área de transferência** (aconteceu no primeiro uso, 30/10/2026): se o Ctrl+C não pegar, o botão direito cola o
  valor ANTERIOR e o `infinity-segredo` aceita (a chave secreta e o token não têm formato conferido). Confira o número de caracteres:
  a chave secreta `GOCSPX-…` tem uns **35**; o token `1//…` passa de **100**. Número igual em duas linhas = a mesma coisa colada duas
  vezes: repita a linha errada. O técnico confere no servidor só o tamanho e o começo de cada valor, sem mostrá-los.
- **Perdeu a linha `infbk1pub:…`?** Ela fica dentro do próprio arquivo da chave (não é segredo):
  `(Get-Content E:\infinity-backup.chave-backup -Raw | ConvertFrom-Json).pub` (troque `E:` pela letra do pendrive).
- No fim: feche a **primeira** janela (a dos valores) e copie qualquer palavra comum (para tirar o último valor da área de
  transferência). Se você usa o histórico da área de transferência do Windows (**Windows + V**), apague de lá os itens.

## Parte 5 — No servidor: o que o técnico grava à mão (o técnico faz, com o seu "sim" escrito, ~5 min)
Três linhas que **não** são segredo e por isso não passam pelo `infinity-segredo` (a lista dele é fechada) — o mesmo modelo do
`MP_HOMOLOGATED_AT`. Antes, o dono escreve no chat do técnico: **"sim, pode gravar as linhas do backup; eu sei que o Google Drive não
tem bloqueio de cópia"**.
- `BACKUP_KEEP_MONTHLY='11'` — guarda no máximo 11 cópias mensais (no Drive, o que sai fica ~30 dias na lixeira: 11 + 1 = 12 meses,
  o que a política de privacidade promete). Com o padrão (12), a prontidão **bloqueia**.
- `BACKUP_PROTECTION_DECLARED_AT='AAAA-MM-DD'` (a data do "sim") e `BACKUP_PROTECTION_DECLARED_BY='Eduardo Villalta (dono)'` — a sua
  ciência de que o Drive não tem bloqueio de cópia. Sem elas, a prontidão **bloqueia**.

Como o técnico grava (no servidor, **como o usuário `infinity`, sem `sudo`**, para o arquivo continuar dele e com permissão 600).
Primeiro, cole esta função (ela não grava nada sozinha): troca a linha se ela existe **uma** vez, acrescenta se não existe, **para com
ERRO** se aparecer mais de uma vez, e no fim mostra a linha — nunca um `sed` que "não casou" em silêncio:
```bash
cd /opt/infinity/app
grava() { local n; n="$(grep -c "^$1=" .env.production || true)"
  if [ "$n" = 0 ]; then [ -z "$(tail -c1 .env.production)" ] || echo >> .env.production; printf '%s\n' "$1='$2'" >> .env.production
  elif [ "$n" = 1 ]; then sed -i "s|^$1=.*|$1='$2'|" .env.production
  else echo "ERRO: $1 aparece $n vezes no .env.production — nada gravado; chame o técnico"; return 1; fi
  echo "agora: $(grep -c "^$1=" .env.production) linha(s) →"; grep -n "^$1=" .env.production; }
```
Depois, uma por vez (cada uma tem de terminar com `agora: 1 linha(s)` e a linha `NOME='valor'` certa):
```bash
grava BACKUP_KEEP_MONTHLY 11
grava BACKUP_PROTECTION_DECLARED_AT AAAA-MM-DD
grava BACKUP_PROTECTION_DECLARED_BY 'Eduardo Villalta (dono)'
ls -l .env.production                                            # -rw------- infinity infinity
```
(`AAAA-MM-DD` = a data do "sim", por exemplo `2026-10-31`. Data no futuro ou em outro formato a prontidão recusa.)

## Parte 6 — Ligar o backup (você faz, ~2 min)
```powershell
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo BACKUP_TARGET
```
Digite `gdrive` (minúsculas) → **Enter**. Desta vez, em "Reiniciar a loja agora?", responda **s** (a loja fica uns segundos fora).

**Conferir (o técnico ou você, ~15 min depois):**
- Depois das **3h** (horário de Brasília) e sem cópia no dia, o primeiro backup começa em até **10 minutos**. Se ligou de madrugada,
  antes das 3h, ele sai às 3h.
- No servidor: `infinity-compose logs --tail 30 backup` → tem de aparecer `backup.succeeded` (com `files` e `bytes`). Se aparecer
  `backup.config_invalid` ou `backup.failed`, o motivo vem junto (sem segredo): chame o técnico.
- No seu Google Drive, na pasta **"Infinity - backups (não apague)"**, aparece um arquivo `infinity-AAAAMMDDT…….ibk`.
- Na prontidão (`infinity-prontidao`): "Backup fora do servidor" **e** "Backup do dia fora do servidor" ficam os dois **bloqueados**
  até a Parte 7 (falta a data da prova, `BACKUP_RESTORE_PROVEN_AT`) — é o esperado. **Não** declare a data antes da prova para "ficar
  igual ao guia". Depois da Parte 7: "Backup do dia…" verde e "Backup fora do servidor", **aviso** (é o Drive).
- **Quem avisa se o backup falhar?** Com o PR dos alertas de operação (R-23, `ALERTAS_SEGURANCA_EMAIL.md` §9) no ar, chega um e-mail
  "Atenção na operação da loja" quando o backup falha ou a configuração dele está errada. **Até esse PR estar no servidor, ninguém avisa
  sozinho:** o técnico roda `infinity-prontidao` **toda segunda-feira** (e depois de cada atualização) e olha "Backup do dia fora do
  servidor". Mesmo com o alerta, faça essa olhada semanal: se o próprio serviço de backup estiver parado, nenhum alerta sai.

## Parte 7 — A prova de que a cópia abre (você faz, com o técnico ao lado, ~30 min; repetir a cada 3 meses)
Faça **no seu PC**, nunca no servidor. A cópia restaurada tem dados de clientes: no fim, **apague tudo** (passo 7).
1. **Baixe a cópia:** no Drive, pasta "Infinity - backups (não apague)", clique com o botão direito no arquivo `.ibk` **mais novo** →
   **Fazer download** (vai para Downloads). Anote a **data** em que o Drive diz que ele foi criado (botão direito → **Informações do
   arquivo**). Se existirem **dois arquivos com o mesmo nome**, **pare** e chame o técnico (alguém pode ter mexido).
2. **Lista de lápides:** se a pasta tiver arquivos `lapides-…json`, baixe o **mais novo** também (é a lista de quem pediu para ser
   apagado — LGPD). Se não tiver nenhum, é normal no começo: ninguém pediu exclusão ainda; você usa `--sem-lapides` no passo 4.
3. **Crie um banco de teste descartável** (Docker Desktop aberto). No PowerShell, **um por vez**:
   ```powershell
   docker run -d --name infinity-restauro -e POSTGRES_PASSWORD=teste-restauro-local -p 127.0.0.1:55499:5432 postgres:16
   ```
   espere uns 15 segundos e:
   ```powershell
   docker exec infinity-restauro psql -U postgres -c "CREATE ROLE restauro LOGIN PASSWORD 'restauro-local' NOSUPERUSER NOCREATEDB NOCREATEROLE;" -c "CREATE DATABASE restauro_teste OWNER restauro;"
   ```
   (Um usuário **comum**, de propósito: o comando recusa restaurar com o administrador do banco, porque uma cópia forjada poderia mandar
   comandos para o computador.)
4. **Restaure** (na pasta do projeto; troque o nome do arquivo e a letra do pendrive):
   ```powershell
   $env:TARGET_DATABASE_URL = "postgresql://restauro:restauro-local@127.0.0.1:55499/restauro_teste"
   $env:BACKUP_PG_DOCKER_CONTAINER = "infinity-restauro"
   pnpm ops:backup-restore --arquivo "$HOME\Downloads\<nome do arquivo>.ibk" --chave E:\infinity-backup.chave-backup --pasta "$HOME\Documents\restauro-teste" --sem-lapides
   ```
   Com a lista do passo 2, troque `--sem-lapides` por `--lapides "$HOME\Downloads\<nome da lista>.json"`.
   - "Senha da chave do backup": cole a senha do gerenciador (não aparece nada) → **Enter**.
   - A tela mostra a **data** da cópia, um código comprido (SHA-256) e as contagens. Confira se a data bate com a do Drive (passo 1)
     e digite **SIM** → **Enter**. Para desistir: **Ctrl+C** (o que foi aberto é apagado).
   - No fim: **"Restauração CONFERIDA"** e uma linha que começa com `pnpm ops:backup-proof` seguida de um código comprido (o
     **recibo**). Com `--sem-lapides` a tela também avisa que o banco restaurado ficou "marcado" — para o teste, tudo bem (ele vai
     ser apagado).
5. **Grave a prova no servidor:** copie **só o recibo** (o código depois de `pnpm ops:backup-proof `) e rode, numa linha só:
   ```powershell
   ssh -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-compose run --rm -T migrate pnpm ops:backup-proof <recibo>
   ```
   Tem de responder `Prova gravada (backup.restore.verified)` e `Declare no .env.production: BACKUP_RESTORE_PROVEN_AT=AAAA-MM-DD`. O
   recibo **não** abre nenhuma cópia; o servidor só o aceita se for de uma cópia que a própria loja gravou e se trouxer a marca que só
   existe dentro dela. Mesmo assim, rode você mesmo e evite mandá-lo por chat ou e-mail: ele vale 7 dias (quem o copiar pode regravar a
   prova nesse prazo).
6. **O técnico grava a data** que o comando mostrou, com a mesma função `grava` da Parte 5 (usuário `infinity`, sem `sudo`; cole a
   função de novo se for outra sessão do terminal). Tem de terminar com `agora: 1 linha(s)`:
   ```bash
   cd /opt/infinity/app
   grava BACKUP_RESTORE_PROVEN_AT AAAA-MM-DD
   ls -l .env.production                                         # -rw------- infinity infinity
   infinity-compose up -d --no-build --no-deps app worker backup
   ```
   Depois, na prontidão, "Backup do dia fora do servidor" fica **verde** e "Backup fora do servidor", **aviso** (é o Drive).
7. **Apague o teste** (tem dados de clientes), no PowerShell:
   ```powershell
   docker rm -f -v infinity-restauro
   Remove-Item -Recurse -Force "$HOME\Documents\restauro-teste"
   Remove-Item "$HOME\Downloads\<nome do arquivo>.ibk"
   ```
   (e a lista `lapides-…json`, se baixou), esvazie a **lixeira** e feche o PowerShell.

**A cada 3 meses** repita a Parte 7 (a prontidão volta a bloquear depois de 92 dias): é o que prova que a cópia abre **e** que você
ainda tem o arquivo da chave e a senha.

## Parte 8 — Se algo der errado
- **"O Google Drive das cópias está sem espaço — libere espaço ou amplie o plano"** (aparece no e-mail "Atenção na operação da loja"
  e no Status da loja; aconteceu de 07 a 10/11/2026, quatro noites sem cópia): o Drive da conta usada pelo backup encheu e o Google
  recusou gravar a cópia nova. Nada está quebrado no sistema. **Você decide** o que fazer: (1) libere espaço na conta do Google
  (esvazie a Lixeira do Drive, apague arquivos que não usa — o espaço do Drive, do Gmail e do Google Fotos é um só) ou (2) amplie o
  plano em [one.google.com](https://one.google.com). O sistema **nunca apaga cópia antiga sozinho** para abrir lugar. Depois de
  liberar, o backup volta sozinho na próxima rodada (depois das 3 tentativas do dia, só no dia seguinte — ou rode
  `pnpm ops:backup-offsite` no servidor para tentar na hora) e a prontidão volta ao verde quando houver um backup bem-sucedido.
- **O backup parou** (a olhada semanal na prontidão deu vermelho ou — depois do PR dos alertas de operação estar no ar — chegou o
  e-mail "Atenção na operação da loja" com "backup fora do servidor falhou"): o motivo está em
  `infinity-compose logs --tail 50 backup`. "Google recusou a autorização" = o token venceu ou foi revogado → rode
  `pnpm ops:backup-gdrive-auth --sem-criar-pasta` no seu PC (Parte 3). **Não esqueça o `--sem-criar-pasta`:** sem ele o comando cria
  uma pasta nova e vazia e mostra outro número de pasta — se você colasse esse número, as cópias novas iriam para a pasta nova e as
  antigas ficariam na outra. Cole **só** o `BACKUP_GDRIVE_REFRESH_TOKEN` (Parte 4, linha 4, respondendo **s** para reiniciar).
  A pasta continua a mesma.
- **Vazou a chave secreta do Google ou o token:** em [myaccount.google.com/permissions](https://myaccount.google.com/permissions),
  remova o acesso do "Infinity Backup"; no Google Cloud, **Clientes** → abra `Backup no PC` → crie uma **nova chave secreta** e apague
  a antiga; refaça as Partes 3 e 4 (linhas 3 e 4) com `--sem-criar-pasta`.
- **Perdeu um pendrive, ou acha que alguém viu a senha da chave:** é preciso **trocar a chave** (Manual, capítulo 10, "Trocar a
  chave"): refaça a Parte 2 com um nome novo (`E:\infinity-backup-2`), a Parte 4 linha 1 (respondendo **s**), espere o backup da
  madrugada e refaça a Parte 7. **Guarde a chave antiga e a senha dela** enquanto houver cópias antigas (até 12 meses).
- **Desligar o backup (plano de volta):** remova o acesso do "Infinity Backup" em
  [myaccount.google.com/permissions](https://myaccount.google.com/permissions) (o servidor para de conseguir gravar na hora) e peça ao
  técnico para esvaziar `BACKUP_TARGET` no servidor, como na Parte 5. As cópias que já estão no Drive continuam lá e continuam abrindo
  com a sua chave.

## Parte 9 — Para o técnico (resumo do que foi conferido no código, 30/10/2026)
- Destino `gdrive` (`src/integrations/backup/gdrive/`): escopo **só** `drive.file` (outro → recusa); a pasta tem de ter sido **criada
  pelo app** (`ops:backup-gdrive-auth` cria; R-04 §13, G-1); envio retomável com MD5 conferido; retenção = lixeira; duplicata de nome
  → recusa.
- As 6 chaves do `.env.production`: `BACKUP_TARGET='gdrive'`, `BACKUP_PUBLIC_KEY`, `BACKUP_GDRIVE_CLIENT_ID`,
  `BACKUP_GDRIVE_CLIENT_SECRET`, `BACKUP_GDRIVE_REFRESH_TOKEN`, `BACKUP_GDRIVE_FOLDER_ID` — todas na lista do `infinity-segredo`, que
  confere o formato da chave pública, do id da pasta e do id do cliente e recusa "NOME=valor". Retenção: modo `app` (padrão no Drive),
  14 diárias, 8 semanais, **11** mensais (`BACKUP_KEEP_MONTHLY`, teto do Drive na prontidão `BACKUP_RETENTION_MAX`).
- Prontidão esperada no fim: `BACKUP_RESTORE` **WARNING** (Drive), `BACKUP_OFFSITE` **READY** (backup com arquivos ≤ 36 h + prova
  com a mesma chave ≤ 92 dias), `BACKUP_RETENTION_MAX` **READY** depois da 1ª listagem do destino (`backup.retention.observed`).
- `ops:backup-proof` roda no servidor pelo contêiner de ferramentas (`infinity-compose run --rm -T migrate …`, o mesmo do
  `infinity-prontidao`); a chave privada nunca vai ao servidor e a credencial da produção nunca vem ao PC.
- No PC, a restauração usa o `pg_restore` do contêiner descartável (`BACKUP_PG_DOCKER_CONTAINER`, recusado em produção) e o banco
  `_teste` com papel comum `NOCREATEROLE`; extensões do schema (`pg_trgm`, `pgcrypto`, `unaccent`) são "confiáveis" no PostgreSQL 16
  e o dono do banco as cria.
- **Aviso de falha:** a auditoria grava `backup.offsite.failed`/`backup.retention.failed`; o e-mail ao dono vem do alerta de operação do
  PR dos alertas (R-23, `ALERTAS_SEGURANCA_EMAIL.md` §9 — inclui a configuração inválida com `BACKUP_TARGET` preenchido). Sem esse PR no
  servidor, o único aviso é a prontidão (`BACKUP_OFFSITE` BLOQUEADO em 36 h): olhada semanal obrigatória. Serviço `backup` parado não
  grava nada — nem o alerta sai (resíduo do R-122).
- **Não testado com conta Google real** (não temos credencial): o primeiro uso do dono é o teste. Se o Google mudar a tela ou um
  passo falhar, anote o erro exato (sem segredo) e corrija este guia.
