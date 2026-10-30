# R-04 — Backup fora do PC: banco + arquivos, criptografado, com restauração provada

> Pedido da coordenação (17/10/2026, aprovado pelo dono para rodar em paralelo com a fila de merges). Branch
> `claude/offsite-backup`, a partir da `main` `d1f95a0`. **Escrito ANTES do código** (regra do `CLAUDE.md`). Toca dados pessoais
> (anexos de clientes, documentos do pedido) e segredos: segue `infinity-secure-change` e passa por `infinity-reviewer` +
> `infinity-security-review` antes do merge.

## 1. Situação hoje (o que o R-04 diz e o código confirma)

- `pnpm ops:backup` (`scripts/ops/backup.sh`) faz só `pg_dump`, **sem criptografia** — agora é **só de desenvolvimento**: recusa produção, homologação e banco fora da própria máquina (2ª passada da revisão final, B-2).
- Os **arquivos** não entram: anexos privados de clientes (fotos de manutenção, pós-venda, devolução, atendimento) e documentos do
  pedido (`PRIVATE_UPLOAD_DIR`, volume `private`) e, sem S3/R2, as imagens públicas (`UPLOAD_DIR`, volume `uploads`).
- Na topologia de referência (`docker-compose.prod.yml`) o backup **nem roda**: a imagem `tools` não tem `pg_dump` e não há
  serviço nem agendamento.
- A prontidão (`BACKUP_RESTORE`) aceita só uma **data declarada** (`BACKUP_RESTORE_PROVEN_AT`): nada confere que existe backup,
  que ele saiu do servidor, nem que a restauração foi feita.

Risco que isso deixa aberto: disco que queima, servidor perdido, ransomware ou alguém que apaga tudo → perda de pedidos, documentos
e anexos de clientes, sem volta.

## 2. O que muda

### 2.1 Backup (`pnpm ops:backup-offsite`, e o serviço `backup` do compose, uma vez por dia)

1. **Banco, numa foto só.** Abre uma transação `REPEATABLE READ`, exporta a foto (`pg_export_snapshot()`), roda
   `pg_dump --format=custom --snapshot=<foto>` e conta as linhas de cada tabela **na mesma foto**. Assim a restauração pode
   comparar as contagens exatas (sem a diferença de quem comprou no meio do backup). `pg_restore --list` valida o arquivo.
2. **Arquivos.** Todos os arquivos de `PRIVATE_UPLOAD_DIR` e, quando as imagens são locais, de `UPLOAD_DIR`, com tamanho e
   SHA-256 de cada um. Os arquivos da loja são gravados uma vez e nunca reescritos (`flag: "wx"`); um que suma no meio da cópia
   (apagado) não derruba o backup: entra no manifesto como "sumiu durante o backup".
3. **Pacote.** Um arquivo só, em formato simples e documentado (§6): o dump, os arquivos e, no fim, o **manifesto** (versão,
   data, última migration, contagens por tabela, SHA-256 do dump e de cada arquivo).
4. **Criptografia com a chave PÚBLICA do dono.** O servidor guarda só a chave pública (`BACKUP_PUBLIC_KEY`): consegue cifrar, mas
   **não consegue abrir** nenhum backup — quem invadir o servidor não lê os backups antigos. A chave privada fica num arquivo
   protegido por senha que o dono guarda **fora do servidor e fora da pasta do projeto** (pendrive + gerenciador de senhas; nunca na
   mesma conta dos backups nem no e-mail). Detalhe técnico no §6.
5. **Envio para fora** por uma porta (`BackupDestination`), sem amarrar a um serviço:
   - `s3` — serviço S3-compatível que aceite gravação condicional (AWS S3, Cloudflare R2 e outros — conferir no provedor escolhido).
     O envio manda o MD5 do arquivo (`Content-MD5`): o provedor **recusa** se chegou diferente; e manda `If-None-Match: *`: o provedor
     recusa gravar por cima de um nome que já existe — isso protege contra **o próprio app** (nome repetido, execução dupla), **não**
     contra quem invadir o servidor: o cabeçalho é posto pelo cliente, e o invasor envia sem ele (revisão N-1). **Obrigatório** (a
     prontidão exige a declaração): bucket só para backup, com **versionamento + bloqueio de objeto** (retenção ≥ 30 dias, modo
     *compliance*), credencial **sem permissão de apagar versões nem de mudar a configuração do bucket**, e regra de ciclo de vida.
     Com isso, o que o invasor grava vira uma **versão nova** do mesmo nome e a boa continua como versão anterior (a restauração
     mostra as versões e baixa a escolhida — §11). Sem essas travas do provedor, quem invadir o servidor consegue destruir os backups.
   - `gdrive` — Google Drive da conta do dono, numa pasta, com permissão `drive.file` (o sistema só enxerga os arquivos que ele
     mesmo criou; não lê o resto do Drive; token com escopo maior é recusado). O Drive devolve o MD5 do que gravou, e o backup
     confere. **Não resiste a quem invadir o servidor**: o Drive não tem bloqueio de objeto, e a mesma permissão que grava também
     apaga o que o sistema criou (a prontidão fica no máximo em AVISO).
   - `dir` — uma pasta (disco montado). Só para teste e para cópia extra: **em produção não conta como "fora do PC"** (a
     prontidão bloqueia).
6. **Retenção** (padrão: 14 diários, 8 semanais, 12 mensais). Dois modos:
   - `provider` (padrão no `s3`): quem apaga é a **regra de ciclo de vida do bucket**; a credencial do servidor não deve ter
     permissão de apagar. LGPD D-11 (PR-L4, MÉDIA-A da conferência do #102 — **proposta, decisão do dono com
     o técnico**): nenhuma cópia passa de 12 meses — `Expiration` das versões atuais em **330 dias** e `NoncurrentVersionExpiration` em **30
     dias** (= o bloqueio de objeto, que é de **exatamente** 30 dias: em *compliance* ele não encurta depois), declarado em
     `BACKUP_LIFECYCLE_DECLARED_AT/BY`. Os 5 dias de folga cobrem o arredondamento para a meia-noite e o atraso da expiração no provedor. Isto
     **substitui** a regra antiga da 3ª conferência (`NoncurrentVersionExpiration` ≥ 365 dias), que não cabia nos 12 meses. **Troca:** a versão
     original, gravada antes da do invasor, fica só 30 dias como versão antiga — e **hoje nada avisa da sobrescrita**: o backup diário só lista o
     destino e lê a data do NOME do arquivo (`parseBackupKey`); a comparação com `LastModified`/versões só existe na hora de restaurar. O
     detector (comparar no backup diário, com alerta) está no `NEXT_STEPS.md` (R-139, item 12). A credencial do servidor precisa de
     `ListBucket` para a prontidão ver o backup mais velho (sem ela, AVISO). A proteção contra um invasor do servidor vem do **provedor** (versionamento + bloqueio de objeto + a
     credencial limitada) — o código só garante que **ele mesmo** não grava por cima (`If-None-Match`; o invasor envia sem o cabeçalho).
   - `app` (necessário no `gdrive`, que não tem ciclo de vida): o próprio comando tira os que saíram da janela — **nunca** o mais
     recente, **nunca** se o envio de hoje falhou, só arquivos com o nome do backup e ignorando nomes com data no futuro (B-2). No
     Drive, "tirar" é mandar para a **lixeira** (30 dias para o dono recuperar) — mas quem tem o servidor também pode apagar de vez.
7. **Registro.** Cada execução grava na auditoria `backup.offsite.succeeded` ou `backup.offsite.failed` (destino, nome do objeto,
   tamanho, SHA-256, quantidades — **sem** segredo, sem caminho do servidor, sem dado de cliente).
8. **Uma execução por vez.** Trava por `pg_try_advisory_lock`: dois containers ao mesmo tempo → o segundo pula.
9. **Agendamento.** O serviço `backup` (imagem `tools`) acorda a cada 10 minutos; depois de `BACKUP_HOUR` (padrão 3h, horário de
   Brasília) e sem backup bem-sucedido no dia, roda. Falhou → tenta de novo na próxima rodada, até 3 vezes no dia (registra cada
   falha). Lê os volumes `uploads` e `private` **só leitura**.

### 2.2 Chave (`pnpm ops:backup-keygen`)

Gera o par de chaves. Mostra a **chave pública** (vai para `BACKUP_PUBLIC_KEY`) e grava a **privada** num arquivo `.chave-backup`
cifrado com uma senha que a **ferramenta gera** (24 caracteres, mostrada uma vez; senha própria só com 16+; `scrypt` N=2^17 +
AES-256-GCM). Roda **no computador do dono** (ou do técnico), não no servidor, e **recusa** gravar dentro de uma pasta de projeto
(git) — revisões A-2 e M-4. Sem a chave privada **e** a senha, nenhum backup abre — por isso o Manual pede duas cópias do arquivo e a senha no
gerenciador de senhas, e o teste de restauração a cada 3 meses prova que elas ainda existem.

### 2.3 Restauração (`pnpm ops:backup-restore`)

> **LGPD (PR-L2, R-08 §14.6):** o comando exige `--lapides <arquivo>` — a lista de lápides mais nova, baixada do destino
> (`infinity-lapides/lapides-<data>-….json`) — ou `--sem-lapides`. Com a lista, depois da conferência das contagens, quem foi
> anonimizado depois deste backup é anonimizado de novo no banco novo e os arquivos dele saem da pasta nova; sem ela, o banco novo fica
> marcado e a prontidão (`PRIVACY_TOMBSTONES`) bloqueia até `pnpm ops:privacy-reapply`. O `restore.sh` (dump local) exige o mesmo
> (`LAPIDES=<arquivo>` ou `SEM_LAPIDES=1`). **Use a lista também no teste trimestral** (revisão do #99): o teste prova o caminho
> inteiro — se a lista estiver velha (falta nela lápide que o banco restaurado já tinha exportado), o comando **recusa** e o banco fica
> marcado; se um arquivo não puder ser apagado da pasta nova, a marca **continua aberta** e o comando sai com erro. No `ops:privacy-reapply` e no
> `restore.sh`, a pasta é a que **contém** `private/`: outra pasta é recusada, e se nenhum arquivo esperado estiver nela a marca fica aberta
> (salvo `--confirmo-ausentes` / `CONFIRMO_AUSENTES=1`, quando o backup é anterior às fotos). Sem as tabelas da
> LGPD no banco restaurado (backup anterior à migration), o comando também sai com erro.

1. Pega o backup: `--arquivo <.ibk>` (baixado do painel do provedor — o caminho simples; conferir lá as versões do nome) ou
   `--objeto <nome> [--versao <id>]` (baixa pelo destino, com uma credencial de **leitura** usada só nessa hora). Política mínima da
   credencial de leitura no S3 (3ª conferência N3-1): `s3:GetObject`, `s3:GetObjectVersion`, `s3:ListBucket` e
   `s3:ListBucketVersions` no bucket do backup — **sem** `Put*` nem `Delete*`. Sem poder listar as versões, `--objeto` **recusa**
   (não baixa a versão atual às cegas) — a menos que o técnico diga qual versão quer (`--versao`).
2. Decifra com o arquivo da chave + senha **para uma pasta temporária**, conferindo a autenticação de cada bloco e o fim do
   arquivo (adulterado ou cortado → recusa, nada é restaurado).
3. Confere o manifesto: SHA-256 do dump e de cada arquivo.
4. **Mostra** o SHA-256 do `.ibk`, a impressão da chave, a data do backup e as contagens (com `--objeto`, também a data de gravação
   do provedor, com aviso se diferir da do nome) e só segue com "SIM". **Um backup que abre não prova que veio da loja** (a chave
   pública não é segredo): por isso o passo 7.
5. Restaura o banco num banco **novo e vazio** (`TARGET_DATABASE_URL`) com um papel **comum**, dono só desse banco: recusa
   superusuário, membro de superusuário ou de papel que executa comando / mexe em arquivo do servidor, e papel com `CREATEROLE` (um
   backup forjado executaria comandos no servidor do banco — §11 N-7, §12 N3-2), banco com qualquer objeto e o banco de produção (pelo
   URL e pela identidade do servidor); tudo numa transação (`--single-transaction`). Restaura os arquivos numa pasta **nova**
   (recusa pasta com conteúdo ou ilegível; extrai em `<pasta>.parcial` e só renomeia depois de conferir).
6. Compara as contagens de cada tabela do banco restaurado com as do manifesto e os SHA-256 dos arquivos.
7. Roda no **computador** do dono/técnico e termina num **recibo** (sem segredo). No servidor, `pnpm ops:backup-proof <recibo>` grava
   `backup.restore.verified` só se o SHA-256 e a impressão da chave baterem com um backup que a loja registrou (revisão M-5); depois,
   `BACKUP_RESTORE_PROVEN_AT=AAAA-MM-DD` no `.env.production`. Qualquer diferença → para e diz o quê.

### 2.4 Prontidão (trava de lançamento)

- `BACKUP_RESTORE` (sem banco, `launchGateChecks`) fica **BLOQUEADO** até: destino `s3` ou `gdrive` configurado (com as variáveis
  dele), `BACKUP_PUBLIC_KEY` válida, `BACKUP_RESTORE_PROVEN_AT` declarada há **no máximo 92 dias** (o teste é trimestral) e as
  travas do destino declaradas (`BACKUP_PROTECTION_DECLARED_AT/BY` — revisão A-1). Google Drive → no máximo **AVISO**. Destino
  `dir` em produção → BLOQUEADO ("não é fora do servidor").
- `BACKUP_OFFSITE` (novo, com banco): **BLOQUEADO** se o último `backup.offsite.succeeded` tem mais de **36 horas**, se não
  incluiu os arquivos, se a impressão da `BACKUP_PUBLIC_KEY` não é a do último backup (chave trocada), ou se não há
  `backup.restore.verified` nos últimos 92 dias **com a mesma chave**, de banco não vazio e de backup recente (revisão M-2).
  0 arquivos → AVISO; falha depois do último sucesso aparece no texto.

## 3. O que não muda (limites, escritos)

- **Imagens públicas no S3/R2** (quando configurado): já ficam fora do servidor, no bucket de imagens; o backup não as copia de
  novo. Recomendação no Manual: ligar o versionamento desse bucket. (Linha de risco pronta no §9.)
- **Segredos** (`.env.production`) continuam **fora** do backup: ficam no cofre do provedor e na cópia offline do dono. Para usar
  um banco restaurado é preciso o **mesmo** `APP_ENCRYPTION_KEY` (2FA e tokens do Mercado Livre estão cifrados com ela) e o mesmo
  `AUTH_SECRET` (códigos de recuperação). `MP_ACCESS_TOKEN` não está no banco (só no ambiente).
- **Ponto no tempo:** um backup por dia → pode perder até ~24 h (RPO). Arquivamento contínuo (WAL) fica para depois.
- **LGPD (revisão B-7):** um dado apagado a pedido do titular continua nos backups até eles saírem da janela (até 12 meses, pelos
  mensais) e **volta** se um backup antigo for restaurado. Depois de restaurar, refazer as exclusões pedidas desde a data do backup
  (registradas na auditoria); a política de privacidade deve dizer o prazo dos backups. (Linha de risco no §9.)
- **O serviço `backup` recebe todo o `.env.production` (revisão B-6):** o acesso ao banco já exige `AUTH_SECRET` e
  `APP_ENCRYPTION_KEY`; um arquivo de ambiente só do backup fica para depois (registrado).
- O `pnpm ops:backup` (local, sem cifrar) continua só para desenvolvimento e recusa o servidor; o backup antes de migration no servidor é o cifrado (`pnpm ops:backup-offsite`) ou o `pg_dump` do roteiro de `IMPLANTACAO_SERVIDOR.md`.
- Loja e painel: **nada muda** para o cliente nem para a equipe.

## 4. Cenários de falha

| Cenário | O que acontece |
|---|---|
| Provedor fora, rede caída, credencial errada | `backup.offsite.failed` com o motivo curto; retenção **não** roda; nova tentativa na próxima rodada (até 3 no dia); passou de 36 h sem sucesso → prontidão BLOQUEADA |
| Envio chega diferente (corrompido no caminho) | S3 recusa pelo `Content-MD5`; Drive: MD5 da resposta diferente → falha (e o arquivo enviado vai para a lixeira) |
| Envio do app com um nome que já existe (acidente) | S3 recusa (`If-None-Match`, 412), a pasta `dir` e o Drive também; provedor que não aceita o cabeçalho → falha clara. Não vale contra o invasor (ele envia sem o cabeçalho) — ver a linha do invasor |
| `pg_dump` falha, versão errada do cliente, banco fora | falha antes de enviar qualquer coisa; temporários apagados |
| Disco sem espaço na pasta temporária | confere ANTES do dump (`statfs`: ~2× banco + arquivos + `BACKUP_MIN_FREE_MB`) e falha sem gravar nada; o pacote é cifrado em fluxo (o pacote nunca fica em claro no disco; o **dump do banco** fica em claro no temporário até ser cifrado e é apagado antes do envio — N-3); sobras de execuções mortas (só as com o formato e a marca do próprio processo — N-11) são apagadas no começo |
| Dois backups ao mesmo tempo (deploy sobreposto) | trava no Postgres: o segundo pula |
| Anexo apagado no meio da cópia | o backup segue; o manifesto conta "sumiu durante o backup" |
| Compra no meio do backup | não entra (ficou depois da foto); entra no backup do dia seguinte; as contagens batem com a foto |
| `BACKUP_PUBLIC_KEY` inválida | recusa **antes** do dump |
| Dono perdeu a chave privada ou a senha | backups ficam inúteis → por isso duas cópias + teste trimestral (que só passa com a chave) |
| Invasor com acesso ao servidor | vê a chave pública (não abre nada) e a credencial do destino. No S3: não lê; **grava versões novas** por cima dos nomes (envia sem `If-None-Match`); com **versionamento + bloqueio de objeto** (modo *compliance*) e credencial sem apagar versões (declarados — a prontidão exige), as versões boas sobrevivem como versão anterior e a restauração mostra as versões e recusa seguir sem `--versao` quando há mais de uma (§11); **sem** essas travas do provedor, destruiria os backups. Pode gravar backups **forjados** (a chave pública não é segredo): eles abrem, mas a prova é recusada (o SHA não está na auditoria e falta a marca secreta do manifesto) e a restauração mostra o SHA antes e recusa alvo superusuário ou membro de papel perigoso. No desastre a auditoria morre com o servidor: a âncora que sobra é a data de gravação do provedor (e, no futuro, o e-mail diário com os SHA-256 — R-136). Pode **trocar** a `BACKUP_PUBLIC_KEY`: a prontidão bloqueia na hora. No `gdrive`: apaga de vez o que o sistema criou (o Drive não tem bloqueio de objeto) → prontidão em AVISO; o Manual recomenda S3-compatível com bloqueio |
| Backup adulterado ou cortado | a autenticação de bloco falha → restauração recusa **antes** de mexer em banco ou pasta |
| Restaurar por cima da produção | recusa: banco com qualquer objeto, banco igual ao `DATABASE_URL` (pelo URL e pela identidade do servidor), papel superusuário, pasta com conteúdo ou ilegível. No desastre real (o banco restaurado vai VIRAR a produção), restaurar num banco novo e só depois apontar o `DATABASE_URL` para ele |
| Log | só contagens, tamanhos, SHA-256 e nome do objeto; nunca caminho do servidor, segredo ou dado de cliente |

## 5. Impacto e rollback

**Impacto.**
- Imagem `tools`: ganha o cliente do PostgreSQL 16 (repositório oficial PGDG). **Não construída localmente** (regra da
  coordenação: sem build/E2E local enquanto a fila usa o runner): o primeiro build da imagem confere, e o passo está no Manual
  e no plano de lançamento.
- `docker-compose.prod.yml`: serviço novo `backup` (imagem `tools`, sem porta, volumes `uploads` e `private` **só leitura**).
- `.env.example`: variáveis `BACKUP_*` novas (sem valor).
- Prontidão: `BACKUP_RESTORE` fica mais exigente e há o `BACKUP_OFFSITE` — a produção já estava bloqueada por eles (R-04 aberto).
- **Sem migration**: o registro usa `audit_logs`.
- Nenhuma tela, e-mail ou regra de dinheiro muda.

**Rollback.** Reverter o commit e tirar o serviço `backup` do compose. Nada a desfazer no banco. Os backups já enviados continuam
no destino e continuam restauráveis: o formato está descrito no §6 (dá para reimplementar o restaurador sem este código) e o
Manual pede para guardar, junto da chave, a versão da loja usada (tag).

## 6. Formato (para restaurar mesmo sem este código)

**Arquivo `.ibk` (cifrado).** `INFBK1\n` (7 bytes) · tamanho do cabeçalho (uint32, big-endian) · cabeçalho JSON
`{ v: 1, alg: "X25519-HKDF-SHA256-AES256GCM-STREAM", epk, salt, chunk, keyId }` · blocos. Chave de cada backup:
`HKDF-SHA256(X25519(efêmera, pública do dono), salt, "infinity-backup v1" ‖ epk ‖ pública do dono)` → 32 bytes. Cada bloco: até
`chunk` (1 MiB) de texto, cifrado com AES-256-GCM, nonce = contador (11 bytes, big-endian) ‖ 1 byte (1 no último bloco, 0 nos
outros), AAD = o cabeçalho inteiro; grava `cifrado ‖ tag (16 bytes)`. Bloco faltando, trocado de lugar ou cortado → falha.

**Pacote (texto, dentro do `.ibk`).** `INFAR1\n` · entradas `[tipo uint8][tamanho do nome uint16][nome UTF-8][tamanho uint64][bytes]`
(tipo 2 = dump do banco, 3 = arquivo, 1 = manifesto JSON, sempre o último) · tipo 0 = fim.

**Chave pública:** `infbk1pub:` + base64url dos 32 bytes X25519. **Arquivo da chave privada:** JSON
`{ v: 1, kind: "infinity-backup-private-key", pub, kdf: "scrypt", N, r, p, salt, iv, ct, tag }` (a privada de 32 bytes cifrada com
AES-256-GCM sob a chave derivada da senha).

## 7. Testes (escritos ANTES do código)

- **Prontidão** (`tests/db/backup-readiness.test.ts`): hoje uma data declarada basta para `BACKUP_RESTORE` READY — o teste exige
  BLOQUEADO sem destino fora do servidor/sem chave pública/com prova velha, e o `BACKUP_OFFSITE` bloqueado sem backup recente com
  arquivos e sem restauração verificada. **Falha na `main`** (é o problema do R-04).
- **Unidade** (`src/modules/backup/__tests__/`): criptografia (ida e volta; bloco adulterado, cortado, trocado de lugar, chave
  errada, cabeçalho trocado → recusa), arquivo da chave privada (senha errada), pacote (ida e volta, entrada truncada), retenção
  (GFS; nunca o mais recente; nada com falha no dia), configuração; adaptadores `s3` (cliente simulado: `Content-MD5`, nome do
  objeto, listagem/remoção só no modo `app`) e `gdrive` (fetch simulado: renovação do token, envio retomável, MD5 conferido).
- **Banco + arquivos, ponta a ponta** (`tests/db/backup-offsite.test.ts`, banco `_test` e pastas temporárias): backup com o
  destino `dir` → auditoria `succeeded` → restauração num banco `_test` **novo** e numa pasta nova → contagens por tabela e SHA-256
  dos arquivos iguais → `backup.restore.verified`; backup adulterado → recusa sem tocar no banco; banco alvo com tabelas e o
  banco de produção → recusa; destino que falha → `failed` e nenhuma retenção; dois backups ao mesmo tempo → um pula.
- Evidência em `docs/evidence/backup-fora-do-pc/` (logs sem caminho local do PC, V-39).

**Como ficou (implementação).**

| Peça | Onde |
|---|---|
| Criptografia, chaves | `src/modules/backup/crypto.ts` (só `node:crypto`) |
| Pacote, retenção, agendamento | `src/modules/backup/archive.ts`, `retention.ts`, `scheduler.ts` |
| Backup e restauração | `src/modules/backup/backup.service.ts`, `restore.service.ts` |
| Portas | `src/modules/backup/ports/backup-destination.ts`, `ports/db-dumper.ts` |
| Destinos e dump | `src/integrations/backup/{s3,gdrive,dir,pg}/` |
| Prontidão | `src/modules/backup/config.ts` (`BACKUP_RESTORE`, `BACKUP_OFFSITE`), ligadas em `src/modules/ops/readiness.ts` |
| Comandos | `scripts/ops/backup-offsite.ts` (`--agendado`), `backup-restore.ts`, `backup-keygen.ts`; `package.json` |
| Infra | `Dockerfile` (imagem `tools` com o cliente do PostgreSQL 16), `docker-compose.prod.yml` (serviço `backup`), `.env.example` |

Os testes dos destinos (`src/integrations/backup/__tests__/destinations.test.ts`), do agendamento e da infraestrutura
(`config/__tests__/backup-infra.test.ts`) foram escritos junto com essas peças; os testes que provam o problema (prontidão, ponta a
ponta, criptografia, pacote) vieram antes (`before.log`). Os testes antigos que diziam "a data basta" (`production-blockers`, `ops`)
passaram a exigir o destino, a chave e a auditoria — a regra mudou de propósito.

`BACKUP_PG_DOCKER_CONTAINER` (usar o `pg_dump` do container do Postgres local) existe só para desenvolvimento/ensaio no Windows e é
**recusado em produção**. Ensaio dos três comandos num banco `_test` descartável: `docs/evidence/backup-fora-do-pc/comandos.log`.

## 8. Passo a passo do dono

No `MANUAL_DO_DONO.md`, capítulo novo "Backup fora do computador": escolher o destino, gerar a chave no próprio computador,
guardar a chave e a senha, conferir que o backup do dia saiu e fazer o teste de restauração a cada 3 meses (com o técnico).

## 9. Linhas do RISK_REGISTER

Prontas em `docs/06-riscos-e-bugs/R-04_LINHAS_PARA_O_REGISTRO.md` — a coordenação aplica quando o PR for aberto (regra: não mexer
no `RISK_REGISTER.md` agora; número novo só com reserva).

## 10. Revisão independente de `f4502d3` (Revisor 2, `coordenacao/handoffs/revisao-r04.md`) — desenho ANTES do código

Veredito: CORREÇÃO OBRIGATÓRIA. A criptografia e a restauração foram aprovadas; caem as promessas que o desenho fazia sobre o
DESTINO e a PROVA. Ordem: este desenho → testes que falham em `f4502d3` (`revisao-before.log`) → código → depois.

| Achado | Decisão |
|---|---|
| **A-1** (ALTA) credencial "só de escrita" do S3 **sobrescreve** um backup pelo nome (os nomes estão na auditoria) | (1) Envio com `If-None-Match: *`: o provedor recusa que **o app** grave por cima de um nome que já existe (resposta 412 → falha clara "já existe um backup com esse nome"); provedor que não aceita o cabeçalho → falha clara (escolher outro ou ligar o recurso). **Não barra o invasor** (2ª conferência, N-1): o cabeçalho é do cliente, e quem tem a credencial envia sem ele — contra o invasor valem só o versionamento e o bloqueio do item (3). (2) Nome único (data + sufixo aleatório) já existia. (3) O bucket **tem** que ter **versionamento + bloqueio de objeto** (retenção ≥ 30 dias) e a credencial **não pode** apagar nem sobrescrever versões: a prontidão exige a declaração `BACKUP_PROTECTION_DECLARED_AT` + `BACKUP_PROTECTION_DECLARED_BY` (quem conferiu no painel do provedor), e o Manual traz o passo. (4) Textos do §2.1 item 6 e do §4 corrigidos: sem essas travas do provedor, um invasor do servidor **consegue** destruir os backups. |
| A-1 no **Google Drive** | O Drive não tem bloqueio de objeto: a permissão `drive.file` deixa o sistema mandar para a lixeira e apagar o que ele criou. Com o Drive, a prontidão fica no máximo em **AVISO** ("não resiste a quem invadir o servidor"), e só com a mesma declaração (o dono ciente). Recomendação escrita: S3-compatível com bloqueio de objeto. |
| **A-2** (ALTA) o Manual mandava gerar o arquivo da chave privada **dentro** do clone do projeto (um `git add -A` o publicaria) | (1) O arquivo da chave passa a ter a extensão própria `.chave-backup` (o comando acrescenta). (2) `ops:backup-keygen` **recusa** gravar dentro de uma árvore git (procura `.git` subindo as pastas) e sugere Documentos/pendrive. (3) Por precaução: `.gitignore` e `.dockerignore` ignoram `*.chave-backup` e `*.ibk`; o `export.sh` aborta com um arquivo assim **ou** com o conteúdo do arquivo da chave. (4) Manual: gerar e guardar fora da pasta do projeto, nunca no servidor, na mesma conta dos backups, no e-mail. Teste de regressão das três coisas. |
| **M-2** (obrigatória) a prova de prontidão se enganava (qualquer chave, troca da chave pública, banco vazio) | O backup grava na auditoria o `keyId` (impressão da chave pública) além do SHA-256. A prova de restauração grava `keyId`, o SHA-256 do `.ibk` restaurado, as contagens e a data do backup. `BACKUP_OFFSITE` exige: `keyId(BACKUP_PUBLIC_KEY)` = `keyId` do último backup = `keyId` da prova; prova com linhas > 0; o backup provado gravado no máximo 14 dias antes da prova. Trocar a chave pública bloqueia na hora até haver backup e prova novos. |
| **M-1** (obrigatória a parte barata) sem autenticidade de origem; `pg_restore` executa o SQL do pacote com o papel do alvo | (1) A restauração **recusa** alvo cujo papel é superusuário (`rolsuper`): um backup forjado executaria comandos no servidor do banco. O Manual ensina a criar um papel dono só do banco novo. (2) `pg_restore --single-transaction` (tudo ou nada). (3) Antes de restaurar, mostra o SHA-256 do `.ibk`, a data do backup (nome e manifesto), a `keyId` e as contagens, e pede "SIM"; com `--objeto`, mostra também a data de gravação do provedor e avisa se diferir da do nome. (4) Texto: "um backup que abre não prova que veio da loja" — a prova (M-5) só vale se o SHA bater com um backup que a loja registrou. (5) Assinatura Ed25519 do manifesto: **não feita**; registrada como risco (R-136), porque protege só contra quem tem o destino, e esse caso já cai na conferência do SHA contra a auditoria. |
| **M-5** a prova gravava na produção, o que levaria a chave privada ao servidor ou a credencial da produção ao PC | A restauração roda **no computador** do dono/técnico e termina com um **recibo** (SHA-256 do `.ibk`, `keyId`, contagens, data) — sem segredo. No servidor, `pnpm ops:backup-proof <recibo>` grava `backup.restore.verified` **só** se o SHA e a `keyId` baterem com um `backup.offsite.succeeded` da própria loja, com linhas > 0 e recibo dos últimos 7 dias. A chave privada nunca toca o servidor; a credencial da produção nunca vai ao PC. |
| **M-6** disco: `/tmp` recebia o dump, o pacote em claro e o cifrado (~2× anexos + 3× banco), sem limpeza nem checagem | O pacote passa a ser cifrado **em fluxo** (nunca fica em claro no disco): no disco só o dump e o cifrado. Ao começar, apaga sobras `infinity-backup-*` de execuções que morreram (com a trava na mão, nenhuma outra está rodando). Antes do dump, confere o espaço livre (`statfs`): precisa de ~2× (banco + arquivos) + `BACKUP_MIN_FREE_MB` (padrão 2048) livres; senão falha **antes** de gravar qualquer coisa. |
| **M-7** o texto prometia a lixeira do Drive, mas o código apagava de vez | Retenção e "envio errado" no Drive mandam para a **lixeira** (`trashed: true`), não apagam. Texto corrigido: a lixeira guarda 30 dias, mas quem tem o servidor também pode apagar de vez o que o sistema criou. |
| **M-3** o token do Drive não tinha o escopo conferido e o Manual não tinha o passo | O token é **recusado** se o escopo não for só `drive.file`. Comando novo `pnpm ops:backup-gdrive-auth` (no computador do técnico): autorização no navegador com escopo `drive.file` fixo (PKCE, porta local), devolve o "refresh token". Passo a passo no Manual. **Não testado com conta real** (não temos credencial; fica para o 1º uso do dono). |
| **M-4** senha mínima de 12 e scrypt N=2^15 | scrypt N=2^17; o `keygen` **gera** a senha (forte, mostrada uma vez) por padrão; senha própria só com 16+ caracteres. |
| Baixas | B-1 alvo "vazio" passa a olhar todos os esquemas e a identidade do banco (nome + servidor), não só o URL; B-2 retenção ignora nomes com data no futuro (envenenamento); B-3 teto para o tamanho do bloco declarado no cabeçalho (16 MiB), para o cabeçalho (4 KiB) e para o manifesto (64 MB); B-4 mantém `sslmode` e afins no URL (tira só os parâmetros do Prisma); B-5 `BACKUP_KEY_PASSPHRASE` recusada em produção e o `pg_dump`/`pg_restore` recebem só o ambiente necessário; B-7 LGPD escrito no §3; B-8 arquivo com nome fora do padrão é pulado e contado (não derruba o backup); B-9 `BACKUP_OFFSITE` cita falha recente também quando está verde, e 0 arquivos vira AVISO; B-10 erro ao ler a pasta alvo = recusa, e falha no `rename` final diz onde ficaram os arquivos; B-12 linhas de risco (R-136, R-137). B-6 (o serviço recebe todo o `.env.production`) fica registrado: o acesso ao banco exige `AUTH_SECRET` e `APP_ENCRYPTION_KEY` mesmo assim. B-11 é o CI no Linux, no PR. |

**Cenários de falha (novos).** O app tenta gravar de novo um nome que já existe → o provedor recusa (412). Invasor do servidor grava
por cima de um backup (sem o cabeçalho — corrigido na 2ª conferência, N-1) → com versionamento + bloqueio, a versão antiga continua
como versão anterior (§11). Invasor troca `BACKUP_PUBLIC_KEY` → `BACKUP_OFFSITE` bloqueia na hora. Backup forjado com a chave
pública → abre, mas a prova é recusada (SHA não está na auditoria) e a restauração mostra o SHA para o técnico comparar; com alvo
superusuário, recusa. Disco sem espaço → falha antes do dump, nada é escrito. Token do Drive com escopo amplo → recusado.

**Impacto.** Mais trabalho uma vez para o dono/técnico (bucket com versionamento + bloqueio; papel do banco de restauração; recibo
levado ao servidor). Variáveis novas: `BACKUP_PROTECTION_DECLARED_AT/BY`, `BACKUP_MIN_FREE_MB`. **Rollback:** reverter os commits; sem
migration; backups já gravados continuam restauráveis (o formato do `.ibk` não muda; o arquivo da chave antigo, N=2^15, ainda abre).

## 11. 2ª conferência de `e584b78` (Revisor 2, `coordenacao/handoffs/revisao-r04.md`) — desenho ANTES do código

Veredito: APROVADO COM RISCO RESIDUAL, com condições (N-1, N-2, N-3, CI no Linux). Ordem: este desenho → testes que falham em
`e584b78` (`revisao2-before.log`) → código → depois (`revisao2-after.log`).

| Achado | Decisão |
|---|---|
| **N-1** (MÉDIA) os textos diziam que o `If-None-Match` impede **o invasor** de gravar por cima | **É falso**: o cabeçalho é posto pelo próprio app; ele evita que **o app** grave por cima por engano, e quem tem a credencial envia **sem** ele. Contra o invasor do servidor só valem **versionamento + bloqueio de objeto** no bucket (declarados; o app não confere — R-136). Com versionamento, o invasor grava uma **versão nova** com o mesmo nome e a boa continua como versão anterior. Por isso: (1) `ops:backup-restore --objeto` lista as **versões** do nome (S3: `ListObjectVersions`); como o app nunca grava duas vezes o mesmo nome, **mais de uma versão = suspeita**: a restauração mostra as versões (data de gravação de cada uma) e **recusa** seguir sem `--versao <id>`, recomendando a mais antiga; (2) `--versao <id>` baixa aquela versão (`GetObject` com `VersionId`); Drive e pasta não têm versões → recusa clara; (3) o aviso "data do nome × data de gravação" cai de 1 dia para **6 horas** (o envio termina minutos depois do nome; uma versão forjada horas depois passava); (4) credencial de leitura sem permissão de listar versões → aviso "confira as versões no painel do provedor"; (5) Manual: o passo da **versão anterior**, o bloqueio no modo ***compliance*** (no *governance* a conta-raiz apaga) e o roteiro de **troca de chave**. Textos corrigidos: §2.1 itens 5 e 6, §4, §10, linhas de risco, `LAUNCH_READINESS`, `.env.example`, comentário do adapter S3 e a mensagem da prontidão ("não apaga versões nem muda a configuração do bucket" — gravar versão nova a credencial sempre consegue). |
| **N-2** (MÉDIA) o recibo se montava só com SHA + `keyId` (que estão na auditoria) e a data do backup vinha do recibo | **Parte barata:** `ops:backup-proof` grava a data do backup, as tabelas e as linhas **da auditoria** (`backup.offsite.succeeded` achada pelo SHA), nunca do recibo; o sucesso passa a gravar o total de linhas (`rows`); recibo com tabelas ou linhas diferentes da auditoria → recusa. **Parte forte (barata aqui, feita agora):** cada backup leva no manifesto **cifrado** uma marca aleatória de 32 bytes (`proof`); a auditoria guarda só o SHA-256 dela (`proofHash`); o recibo traz a marca — só quem abriu o backup com a chave privada a conhece — e o servidor confere (comparação em tempo constante). Recibo montado com o que está na auditoria → recusado. Backup sem marca (anterior a esta versão) → recusa "faça um backup novo e refaça o teste". A marca não abre nada: o recibo continua sem nada que abra um backup. |
| **N-3** (BAIXA) o texto dizia "nada fica em claro no disco" | Texto corrigido: só o **pacote** é cifrado em fluxo; o **dump do banco** fica em claro na pasta temporária do servidor até ser cifrado (minutos) e é apagado antes do envio; processo morto → a próxima execução apaga. Ligar o `pg_dump` direto na cifra mudaria o formato do pacote (o tamanho da entrada vem antes dos bytes) e é o caminho do N-5: **registrado** (R-137), não feito. |
| N-4 | (1) Ctrl+C na pergunta do "SIM" (ou da senha) = **cancelar**: a pergunta trata o Ctrl+C do terminal e devolve "não"; a restauração apaga o temporário e o `.parcial`. (2) Sinal ao processo (SIGINT/SIGTERM/SIGHUP) durante a restauração → apaga o temporário e o `.parcial` antes de sair. (3) Ao começar, apaga sobras `infinity-restore-*` com a marca da ferramenta e mais de 6 horas (queda de luz). (4) Manual: "interrompeu? a próxima restauração limpa". Resíduo (processo morto à força e nenhuma restauração depois) em R-137. |
| N-5 | `EncryptWriter.write` passa a ser em **fila** dentro da classe: escritas simultâneas nunca repetem nonce; `close`/`abort` esperam a fila; escrever depois de fechar → erro. Teste com escritas simultâneas. |
| N-6 | Drive: `put` recusa se já existe arquivo com o mesmo nome (`infinityKey`), sem enviar; baixar ou apagar um nome com **duplicata** → recusa ("mais de um arquivo com o mesmo nome — possível adulteração; confira no Drive"). A retenção então falha e é registrada (`backup.retention.failed`) sem mandar nada para a lixeira. |
| N-7 | A restauração recusa também papel **membro** de um papel superusuário (ele poderia `SET ROLE`) ou de `pg_execute_server_program`, `pg_write_server_files`, `pg_read_server_files`. Texto do R-136: "reduz", não "impede". |
| N-8 | Erro no meio do pacote → `abort()` da cifra (fecha o descritor e apaga o parcial) antes de apagar o temporário. |
| N-9 | O teste do espaço passa a casar com "espaço livre insuficiente" (não com o nome do arquivo de teste). |
| N-10 | `BACKUP_RESTORE_CONFIRM=SIM` (ensaio sem terminal) é ignorado em produção, como a senha por ambiente. |
| N-11 | A varredura só apaga pasta com o formato exato que o próprio processo cria (`infinity-backup-` + 6 caracteres) **e** com a marca `.infinity-tmp` que ele grava dentro; o resto fica. Mesma regra para `infinity-restore-*` (N-4). |
| Antes do 1º uso real (registrados em R-136/R-137) | teste com S3 real (`If-None-Match` + bloqueio em *compliance*) e Drive real; e-mail diário com nome + SHA-256 dos backups (âncora fora do servidor, que sobrevive ao desastre); `env_file` só do backup (B-6); dump direto na cifra ou `tmpfs` (N-3); resíduos do A-2 (link simbólico/junção; extensão em maiúsculas). |

**Cenários de falha (novos).** Invasor grava uma versão nova com o mesmo nome logo depois das 3h → `--objeto` vê 2 versões e recusa sem
`--versao`; o Manual manda a mais antiga. Invasor monta um recibo com o que está na auditoria → recusado (falta a marca). Recibo com data,
tabelas ou linhas inventadas → valem as da auditoria / recusado. Duas escritas simultâneas na cifra → em fila. Ctrl+C no "SIM" →
cancelado e limpo. Papel com `pg_execute_server_program` ou membro de superusuário → recusado. Duplicata plantada no Drive → recusa e
retenção parada. Pasta `infinity-backup-notas` do técnico no temporário → fica.

**Impacto.** O formato do `.ibk` **não muda** (o manifesto ganha o campo `proof`; versões antigas ignoram). Backups gravados antes desta
versão abrem, mas **não servem de prova** (sem marca) — ainda não existe backup real. A auditoria `backup.offsite.succeeded` ganha
`rows` e `proofHash`; o recibo ganha `proof`. Porta do destino: `get` aceita versão e há `versions` (opcional). **Rollback:** reverter os
commits; sem migration; recibos novos não valem em código antigo (precisaria refazer o teste).

**Achado no ensaio dos comandos (depois da 1ª versão do código, antes do commit).** `--objeto … --versao <id>` num destino sem versões (a
pasta) era **ignorado** e a restauração seguia com a versão atual; com a lista de versões negada pelo provedor, idem. A lógica saiu do
script para `fetchBackupObject` (`restore-source.ts`): a versão pedida vale sempre (destino sem versões recusa; sem a lista, vai direto ao
provedor, com aviso). Os testes que reproduzem falharam antes do conserto (`revisao2-before.log`, fim do arquivo).

## 12. 3ª conferência de `989ca1d` (Revisor 2) — desenho ANTES do código

Veredito: APROVADO COM RISCO RESIDUAL — pode seguir para o push; antes do **merge**, N3-1 e o CI no Linux. Ordem: este desenho →
testes que falham em `989ca1d` (`revisao3-before.log`) → código → depois (`revisao3-after.log`).

| Achado | Decisão |
|---|---|
| **N3-1** (MÉDIA) sem a permissão de listar versões, `--objeto` só avisava e baixava a versão **atual** (que pode ser a do invasor) | `--objeto` **recusa** quando a listagem das versões falha e não há `--versao`, dizendo o que falta: a credencial de leitura precisa de `s3:ListBucketVersions` e `s3:GetObjectVersion` — ou baixar pelo painel do provedor a versão certa e usar `--arquivo`. Com `--versao`, segue com a versão pedida (com o aviso). Política mínima da credencial de leitura no §2.3 e no Manual: `GetObject`, `GetObjectVersion`, `ListBucket`, `ListBucketVersions`; sem `Put*`/`Delete*`. Teste: listagem lança, sem `--versao` → recusa **sem baixar**. |
| N3-2 | A restauração recusa também papel com `CREATEROLE` (em PostgreSQL ≤ 15 ele pode dar a si mesmo `pg_execute_server_program`). Manual: o papel de teste é `NOCREATEROLE`. Teste no banco. |
| N3-3 | Na limpeza por sinal, `rmSync` tenta de novo algumas vezes (no Windows o `pg_restore` pode estar segurando o arquivo); se ainda falhar, mostra **"APAGUE esta pasta: …"** no terminal. Teste com a remoção simulada. |
| N3-4 | Quando a versão atual do nome é um **marcador de exclusão** (alguém "apagou"), o S3 devolve as versões guardadas e **nenhuma** é a atual: `--objeto` passa a recusar nesse caso sem `--versao` (mesmo com uma versão só) e lista as versões guardadas. Teste. |
| N3-5 | No servidor, a varredura das sobras `infinity-backup-*` só apaga as com mais de **12 horas** (duas execuções com a mesma pasta de temporários — outro ambiente — nunca apagam a pasta uma da outra). A sobra de uma execução que morreu sai no backup do dia seguinte. |
| Ideias de ataque 2 e 3 | (2) Manual e §2.1 item 6: a regra de ciclo de vida não expira versões não atuais antes de 12 meses. (3) Backup forjado com **nome novo** (uma versão só, data coerente): só uma âncora fora do servidor resolve — o e-mail diário com nome + SHA-256 continua no plano do R-136, agora com este cenário escrito. |

**Cenários de falha (novos).** Credencial de leitura "comum" (sem listar versões) → recusa com o que falta, nada é baixado. Invasor
"apaga" com marcador de exclusão → recusa e lista as versões guardadas. Papel `CREATEROLE` → recusado. Ctrl+C no Windows com o dump
preso → nova tentativa e, se falhar, "APAGUE esta pasta". Dois ambientes com a mesma pasta de temporários → a sobra recente do outro
fica.

**Impacto.** Sem mudança de formato nem de auditoria. Quem restaura com `--objeto` precisa da credencial de leitura com as quatro
permissões (ou usa `--arquivo`). **Rollback:** reverter os commits; sem migration.

## 13. Primeiro uso real: Google Drive (Arquiteto 14, 30/10/2026) — desenho ANTES do código

Decisão do dono (26/10): destino `gdrive`. Ao escrever o passo a passo clique a clique
([`GUIA_BACKUP_GOOGLE_DRIVE.md`](GUIA_BACKUP_GOOGLE_DRIVE.md)), cada comando foi conferido no código. Dois furos impediam ou
atrapalhavam o fluxo:

| Furo | Por quê | Correção |
|---|---|---|
| **G-1 (impede o backup)** a pasta do Drive | Com o escopo `drive.file`, o app só enxerga o que **ele mesmo** criou. Uma pasta criada à mão pelo dono no site do Drive é invisível para o app: gravar dentro dela dá 404 ("File not found") e o backup falha todo dia. O Manual mandava o dono informar o id de uma pasta, sem dizer quem a cria. | `pnpm ops:backup-gdrive-auth` passa a **criar a pasta** com a própria autorização (dona: a conta do dono; criada pelo app: visível para ele) e mostra `BACKUP_GDRIVE_FOLDER_ID=…` junto com o token. `--sem-criar-pasta`: só renova a autorização (a pasta antiga continua acessível — a permissão é do aplicativo OAuth, não do token). A pasta é conferida (id no formato que o destino aceita). |
| **G-2 (vaza o segredo no PC)** o segredo do cliente OAuth | O comando só lia `BACKUP_GDRIVE_CLIENT_ID/SECRET` do ambiente: no PowerShell, `$env:…="…"` fica gravado no histórico do PSReadLine (arquivo em texto no perfil do Windows). | Sem as variáveis e com terminal, o comando **pergunta**: o ID visível, o segredo **sem eco** (a mesma pergunta da senha da chave). As variáveis continuam valendo (ensaio). |
| **G-3 (erro de cópia só aparece de madrugada)** colar no `infinity-segredo` | Os comandos do PC mostravam `NOME=valor`; colar a linha inteira (ou a linha errada) gravava um valor que o backup recusa só na hora de rodar. | `ops:backup-keygen` e `ops:backup-gdrive-auth` mostram cada valor **sozinho** na linha; o `infinity-segredo` recusa valor que começa com `NOME=` e confere o formato de `BACKUP_PUBLIC_KEY` (`infbk1pub:` + 43), `BACKUP_GDRIVE_FOLDER_ID` (o do destino) e `BACKUP_GDRIVE_CLIENT_ID` (`….apps.googleusercontent.com`) — "nada mudou", como o `ME_SANDBOX`. Muda `scripts/deploy/`: reinstalar os comandos (`IMPLANTACAO_SERVIDOR.md` §8) antes da Parte 4 do guia. |

Achados que **não** são código (vão no guia): o app do Google Cloud tem de ser **publicado** ("Em produção") — em "Em teste" o
Google faz o token de atualização **vencer em 7 dias** e o backup para sozinho; a **API do Google Drive** tem de ser ativada no
projeto; `BACKUP_KEEP_MONTHLY='11'` não existe no `.env.production` (o `06-env.sh` não cria a linha) e as declarações
(`BACKUP_PROTECTION_DECLARED_AT/BY`, `BACKUP_RESTORE_PROVEN_AT`) seguem o modelo do `MP_HOMOLOGATED_AT`: o técnico grava à mão,
como o usuário `infinity`, com a autorização escrita do dono; `ops:backup-proof` roda no servidor por
`infinity-compose run --rm -T migrate pnpm ops:backup-proof <recibo>`.

**Cenários de falha.** Google fora / rede caída na criação da pasta → o comando falha e **não** mostra o token pela metade (mostra
tudo só no fim; rodar de novo é seguro: o token antigo continua válido até ser revogado; uma pasta vazia pode sobrar). Escopo
diferente de `drive.file` → recusa antes de criar a pasta (como antes). Dono roda duas vezes → duas pastas: vale a do último
`BACKUP_GDRIVE_FOLDER_ID` colado; a outra fica vazia (pode ir para a lixeira). Dono colou o id errado → o backup falha no envio
(`backup.offsite.failed`, prontidão BLOQUEADA em 36 h). **Quem avisa:** neste PR, ninguém sozinho — a prontidão só roda à mão e no
`infinity-atualizar`; por isso o guia manda o técnico rodar `infinity-prontidao` toda semana (revisão do #161, ALTA-1). O e-mail ao dono
vem do PR dos alertas de operação (R-23, `docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md` §9), que lê `backup.offsite.failed`,
`backup.retention.failed` e a configuração inválida. Token revogado ou vencido → idem;
`--sem-criar-pasta` renova sem trocar a pasta (sem a flag, o comando cria outra pasta e avisa na tela para não colar o id novo numa renovação). Acesso de outra pessoa: o segredo e o token só aparecem no terminal do dono (o
guia manda rodar na janela dele, nunca pelo chat); a pasta é privada da conta do dono.

**Impacto.** Os comandos do PC do dono (`backup-gdrive-auth.ts`, `backup-keygen.ts`), a biblioteca da autorização
(`gdrive-auth.ts`) e as conferências de formato do `infinity-segredo` (`definir-segredo.sh`, só para 3 nomes do backup e o prefixo
`NOME=`): nada muda no backup diário, no formato, na auditoria nem na prontidão. Sem migration.
**Rollback:** reverter o commit (e reinstalar os comandos do servidor); quem já autorizou continua com o token e a pasta (são do
Google, não do código). Testes: `src/integrations/backup/__tests__/gdrive-first-use.test.ts` (antes/depois em
`docs/evidence/backup-fora-do-pc/arq14-*.log`) e os casos novos de `config/__tests__/deploy-segredo.test.ts` (com terminal: só no CI
Linux, como os do `ME_SANDBOX`).
