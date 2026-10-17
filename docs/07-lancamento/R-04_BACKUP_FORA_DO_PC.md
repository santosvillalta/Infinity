# R-04 — Backup fora do PC: banco + arquivos, criptografado, com restauração provada

> Pedido da coordenação (17/10/2026, aprovado pelo dono para rodar em paralelo com a fila de merges). Branch
> `claude/offsite-backup`, a partir da `main` `d1f95a0`. **Escrito ANTES do código** (regra do `CLAUDE.md`). Toca dados pessoais
> (anexos de clientes, documentos do pedido) e segredos: segue `infinity-secure-change` e passa por `infinity-reviewer` +
> `infinity-security-review` antes do merge.

## 1. Situação hoje (o que o R-04 diz e o código confirma)

- `pnpm ops:backup` (`scripts/ops/backup.sh`) faz só `pg_dump` do banco, no **mesmo disco** do servidor, **sem criptografia**.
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
   protegido por senha que o dono guarda **fora do servidor** (pendrive + gerenciador de senhas). Detalhe técnico no §6.
5. **Envio para fora** por uma porta (`BackupDestination`), sem amarrar a um serviço:
   - `s3` — qualquer serviço S3-compatível (Backblaze B2, Cloudflare R2, AWS S3, Wasabi, MinIO). O envio manda o MD5 do arquivo
     (`Content-MD5`): o provedor **recusa** se chegou diferente. Credencial recomendada: **só de escrita**, num bucket só para
     backup (diferente do bucket de imagens), com regra de ciclo de vida e, se o provedor tiver, bloqueio de objeto.
   - `gdrive` — Google Drive da conta do dono, numa pasta, com permissão `drive.file` (o sistema só enxerga os arquivos que ele
     mesmo criou; não lê o resto do Drive). O Drive devolve o MD5 do que gravou, e o backup confere.
   - `dir` — uma pasta (disco montado). Só para teste e para cópia extra: **em produção não conta como "fora do PC"** (a
     prontidão bloqueia).
6. **Retenção** (padrão: 14 diários, 8 semanais, 12 mensais). Dois modos:
   - `provider` (padrão no `s3`): quem apaga é a **regra de ciclo de vida do bucket**; a credencial do servidor nem tem
     permissão de apagar (um invasor não consegue apagar os backups).
   - `app` (necessário no `gdrive`, que não tem ciclo de vida): o próprio comando apaga os que saíram da janela — **nunca** o mais
     recente, **nunca** se o envio de hoje falhou, e só arquivos com o nome do backup.
7. **Registro.** Cada execução grava na auditoria `backup.offsite.succeeded` ou `backup.offsite.failed` (destino, nome do objeto,
   tamanho, SHA-256, quantidades — **sem** segredo, sem caminho do servidor, sem dado de cliente).
8. **Uma execução por vez.** Trava por `pg_try_advisory_lock`: dois containers ao mesmo tempo → o segundo pula.
9. **Agendamento.** O serviço `backup` (imagem `tools`) acorda a cada 10 minutos; depois de `BACKUP_HOUR` (padrão 3h, horário de
   Brasília) e sem backup bem-sucedido no dia, roda. Falhou → tenta de novo na próxima rodada, até 3 vezes no dia (registra cada
   falha). Lê os volumes `uploads` e `private` **só leitura**.

### 2.2 Chave (`pnpm ops:backup-keygen`)

Gera o par de chaves. Mostra a **chave pública** (vai para `BACKUP_PUBLIC_KEY`) e grava a **privada** num arquivo cifrado com a
senha que o dono escolhe (mínimo 12 caracteres; `scrypt` + AES-256-GCM). Roda **no computador do dono** (ou do técnico), não no
servidor. Sem a chave privada **e** a senha, nenhum backup abre — por isso o Manual pede duas cópias do arquivo e a senha no
gerenciador de senhas, e o teste de restauração a cada 3 meses prova que elas ainda existem.

### 2.3 Restauração (`pnpm ops:backup-restore`)

1. Pega o backup: `--arquivo <.ibk>` (baixado do painel do provedor — o caminho simples) ou `--objeto <nome>` (baixa pelo destino,
   com uma credencial de **leitura** usada só nessa hora).
2. Decifra com o arquivo da chave + senha **para uma pasta temporária**, conferindo a autenticação de cada bloco e o fim do
   arquivo (adulterado ou cortado → recusa, nada é restaurado).
3. Confere o manifesto: SHA-256 do dump e de cada arquivo.
4. Restaura o banco num banco **novo e vazio** (`TARGET_DATABASE_URL`): recusa banco com tabelas e recusa o mesmo banco do
   `DATABASE_URL` (produção). Restaura os arquivos numa pasta **nova** (recusa pasta com conteúdo; extrai em `<pasta>.parcial` e só
   renomeia depois de conferir).
5. Compara as contagens de cada tabela do banco restaurado com as do manifesto e os SHA-256 dos arquivos.
6. Tudo igual → grava `backup.restore.verified` na auditoria do banco de produção (qual backup, quando, contagens conferidas) e
   mostra a linha `BACKUP_RESTORE_PROVEN_AT=AAAA-MM-DD` para o `.env.production`. Qualquer diferença → para e diz o quê.

### 2.4 Prontidão (trava de lançamento)

- `BACKUP_RESTORE` (sem banco, `launchGateChecks`) fica **BLOQUEADO** até: destino `s3` ou `gdrive` configurado (com as variáveis
  dele), `BACKUP_PUBLIC_KEY` válida e `BACKUP_RESTORE_PROVEN_AT` declarada há **no máximo 92 dias** (o teste é trimestral). Destino
  `dir` em produção → BLOQUEADO ("não é fora do servidor").
- `BACKUP_OFFSITE` (novo, com banco): **BLOQUEADO** se o último `backup.offsite.succeeded` tem mais de **36 horas**, se não
  incluiu os arquivos, ou se não há `backup.restore.verified` nos últimos 92 dias.

## 3. O que não muda (limites, escritos)

- **Imagens públicas no S3/R2** (quando configurado): já ficam fora do servidor, no bucket de imagens; o backup não as copia de
  novo. Recomendação no Manual: ligar o versionamento desse bucket. (Linha de risco pronta no §9.)
- **Segredos** (`.env.production`) continuam **fora** do backup: ficam no cofre do provedor e na cópia offline do dono. Para usar
  um banco restaurado é preciso o **mesmo** `APP_ENCRYPTION_KEY` (2FA e tokens do Mercado Livre estão cifrados com ela) e o mesmo
  `AUTH_SECRET` (códigos de recuperação). `MP_ACCESS_TOKEN` não está no banco (só no ambiente).
- **Ponto no tempo:** um backup por dia → pode perder até ~24 h (RPO). Arquivamento contínuo (WAL) fica para depois.
- O `pnpm ops:backup`/`ops:restore` antigos (local, sem cifrar) continuam existindo: servem para o backup antes de migration.
- Loja e painel: **nada muda** para o cliente nem para a equipe.

## 4. Cenários de falha

| Cenário | O que acontece |
|---|---|
| Provedor fora, rede caída, credencial errada | `backup.offsite.failed` com o motivo curto; retenção **não** roda; nova tentativa na próxima rodada (até 3 no dia); passou de 36 h sem sucesso → prontidão BLOQUEADA |
| Envio chega diferente (corrompido no caminho) | S3 recusa pelo `Content-MD5`; Drive: MD5 da resposta diferente → falha (e o arquivo enviado é apagado se o modo permitir) |
| `pg_dump` falha, versão errada do cliente, banco fora | falha antes de enviar qualquer coisa; temporários apagados |
| Disco cheio na pasta temporária | falha; temporários apagados no `finally` |
| Dois backups ao mesmo tempo (deploy sobreposto) | trava no Postgres: o segundo pula |
| Anexo apagado no meio da cópia | o backup segue; o manifesto conta "sumiu durante o backup" |
| Compra no meio do backup | não entra (ficou depois da foto); entra no backup do dia seguinte; as contagens batem com a foto |
| `BACKUP_PUBLIC_KEY` inválida | recusa **antes** do dump |
| Dono perdeu a chave privada ou a senha | backups ficam inúteis → por isso duas cópias + teste trimestral (que só passa com a chave) |
| Invasor com acesso ao servidor | vê a chave pública (não abre nada) e a credencial de escrita: consegue gravar lixo, **não** consegue ler; no modo `provider` também não apaga. No `gdrive` (modo `app`) a credencial apaga o que ela criou → o Manual recomenda o S3-compatível com bloqueio de objeto |
| Backup adulterado ou cortado | a autenticação de bloco falha → restauração recusa **antes** de mexer em banco ou pasta |
| Restaurar por cima da produção | recusa: banco com tabelas, banco igual ao `DATABASE_URL`, pasta com conteúdo |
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
