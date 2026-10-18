# Linhas prontas para o RISK_REGISTER — backup fora do PC (R-04)

> **Aplicadas no `RISK_REGISTER.md` no PR do backup (17/10/2026, depois do merge do #77):** linha do R-04 atualizada, R-136 (MEDIUM) e
> R-137 (LOW) na seção "Adicionados em 17/10/2026", contagem e bloco 131–140 (próximo livre: R-138). Este arquivo fica como a origem do
> texto. Antes, a coordenação tinha pedido para **não** mexer no `RISK_REGISTER.md` enquanto a fila de merges andava. Números **reservados pela coordenação** para este pacote: **R-136** e **R-137**
> (17/10/2026, revisão de `f4502d3`). Desenho: `docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md` (§10 = revisão independente; §11 =
> 2ª conferência; §12 = 3ª conferência).

## R-04 (atualizar a linha existente)

Coluna "Mitigação/Plano" passa a dizer:

> **Corrigido no código (PR do backup fora do PC):** `pnpm ops:backup-offsite` + serviço `backup` do compose (diário): banco numa
> foto só (`pg_dump --snapshot`, contagens na mesma foto) + anexos privados + imagens locais, num pacote cifrado **em fluxo** com a
> chave **pública** do dono (o servidor não abre os backups; o pacote nunca fica em claro no disco; o **dump do banco** fica em claro
> no temporário do servidor até ser cifrado e sai antes do envio; espaço livre conferido antes), enviado para fora por porta: `s3`
> S3-compatível com `Content-MD5` e `If-None-Match: *` (o **app** não grava por cima de um nome que já existe — não barra quem tem a
> credencial), ou `gdrive` só com o escopo `drive.file` (token com escopo maior é recusado; nome repetido e duplicata recusados) e MD5
> conferido; retenção 14/8/12 (ciclo de vida do provedor ou o próprio comando, que no Drive manda para a lixeira e ignora nomes com
> data no futuro); auditoria `backup.offsite.*` com SHA-256, `keyId` da chave, total de linhas e o hash de uma marca aleatória que
> só existe dentro do manifesto cifrado. **Destino:** no `s3`, bucket só de backup com **versionamento + bloqueio de objeto**
> (≥ 30 dias, modo *compliance*) e credencial sem apagar versões nem mudar o bucket, conferidos e declarados
> (`BACKUP_PROTECTION_DECLARED_AT` + `_BY`); sem a declaração, BLOQUEADO; o `gdrive` fica em AVISO (R-136). **Chave:**
> `pnpm ops:backup-keygen` no computador do dono, recusa caminho dentro de um repositório git, arquivo `.chave-backup` (bloqueado no
> `.gitignore`, `.dockerignore` e `export.sh`, que aborta também com o conteúdo do arquivo), senha gerada (ou própria de 16+), scrypt
> N=2^17; troca de chave no Manual. **Restauração** no computador do dono/técnico, nunca no servidor: `pnpm ops:backup-restore` em
> banco e pasta NOVOS; com `--objeto` lista as **versões** do nome e recusa seguir sem `--versao` quando há mais de uma (o app nunca
> grava duas vezes o mesmo nome), quando a atual é um marcador de exclusão ou quando a credencial de leitura não consegue listar as
> versões (política mínima: `GetObject`, `GetObjectVersion`, `ListBucket`, `ListBucketVersions`); recusa papel superusuário, membro
> de superusuário / `pg_execute_server_program` / `pg_*_server_files` ou com `CREATEROLE`, banco com objetos ou igual ao de origem; mostra data/SHA-256/`keyId` e pede SIM (Ctrl+C cancela e apaga o
> temporário; sobras velhas são apagadas na próxima); `pg_restore --single-transaction`, SHA-256 de tudo e contagens conferidos, e
> imprime um **recibo** com a marca; no servidor, `pnpm ops:backup-proof <recibo>` grava `backup.restore.verified` só se SHA, `keyId`,
> contagens e a marca baterem com um `backup.offsite.succeeded` da loja (data e contagens gravadas vêm da auditoria; recibo ≤ 7 dias).
> **Prontidão:** `BACKUP_RESTORE` exige destino fora do servidor + chave pública + declaração de proteção + prova ≤ 92 dias;
> `BACKUP_OFFSITE` exige backup com arquivos ≤ 36 h e `keyId` da `BACKUP_PUBLIC_KEY` = do último backup = da prova (trocar a chave
> pública bloqueia na hora), prova com linhas e de backup gravado até 14 dias antes. Revisão independente de `f4502d3` e 2ª
> conferência de `e584b78`, 3ª de `989ca1d` e 4ª de `21e1a2e` (Revisor 2; a 4ª liberou o push): A-1, A-2, M-1..M-7, N-1..N-11, N3-1..N3-5 e baixas corrigidos ou
> registrados (§10, §11 e §12 do desenho).
> **Falta (operação):** escolher o destino e declarar a proteção, gerar a chave, construir a imagem `tools` (cliente do PostgreSQL
> 16) e fazer o 1º teste de restauração com o dono.

Severidade: continua **Média/Alto** até o 1º teste de restauração com o destino real; depois, Baixa.

## R-136 (novo, MÉDIO) — quem protege as cópias de um invasor do servidor é o provedor; a origem do pacote não é assinada

| Coluna | Texto |
|---|---|
| Risco | **Quem invadir o servidor tem a credencial do destino.** No `s3`, ele **grava versões novas** por cima dos nomes (envia sem `If-None-Match`, que só impede o próprio app); as cópias boas só resistem se o bucket tiver versionamento + bloqueio de objeto (modo *compliance*) e a credencial não puder apagar versões — configuração do provedor, que o app não consegue conferir sozinho (só a declaração `BACKUP_PROTECTION_DECLARED_*`). No **Google Drive** não existe bloqueio: a permissão `drive.file` deixa mandar para a lixeira e apagar de vez o que o sistema criou. E o pacote **não é assinado**: quem tem a chave pública (ela fica no servidor) consegue montar um `.ibk` falso que abre normalmente; no desastre, a auditoria (lista dos SHA-256 legítimos) morre com o servidor |
| Onde | `src/integrations/backup/s3/s3-backup-destination.ts`, `src/integrations/backup/gdrive/gdrive-backup-destination.ts`, `src/modules/backup/config.ts` (`BACKUP_RESTORE`), `src/modules/backup/restore.service.ts`, `src/modules/backup/restore-source.ts`, `scripts/ops/backup-restore.ts` |
| Mitigação hoje | declaração obrigatória (sem ela, BLOQUEADO); a restauração lista as versões do nome e **recusa** seguir sem `--versao` quando há mais de uma, quando a atual é um marcador de exclusão ou quando não consegue listar as versões (credencial de leitura com `ListBucketVersions`/`GetObjectVersion`), e avisa quando a data de gravação difere mais de 6 h da do nome; Drive no máximo em AVISO, com o texto "não resiste a quem invadir o servidor" no Manual e na prontidão; envio errado e retenção no Drive vão para a lixeira, nome repetido e duplicata são recusados; a restauração mostra SHA-256, data e `keyId` antes de restaurar, **reduz** o que um pacote forjado consegue (recusa papel superusuário, membro de superusuário e de `pg_execute_server_program` / `pg_*_server_files`, e `CREATEROLE`; `--single-transaction`); o Manual pede a regra de ciclo de vida sem expirar versões não atuais antes de 12 meses; a prova só vale com o SHA na auditoria **e** a marca de dentro do manifesto cifrado |
| Plano | antes do 1º uso real: teste com S3 real (`If-None-Match` aceito, bloqueio em *compliance*, credencial de leitura com `ListBucketVersions`, regra de ciclo de vida sem expirar versões não atuais antes de 12 meses) e com o Drive real; e-mail diário ao dono com nome + SHA-256 de cada backup (a âncora que sobrevive ao desastre — é o que barra o backup forjado com **nome novo**, uma versão só e data coerente, que nenhuma checagem de versão pega). Depois: assinatura Ed25519 do manifesto com uma chave de assinatura guardada fora do servidor; se o dono escolher o Drive, uma 2ª cópia (S3 com bloqueio) ou cópia manual mensal num disco desligado |
| Dono | Arquiteto |

## R-137 (novo, BAIXO) — limites aceitos do backup fora do PC

| Coluna | Texto |
|---|---|
| Risco | (1) **Sem o arquivo da chave E a senha, nenhum backup abre** — nem para o dono. (2) **Imagens públicas no S3/R2** não entram no backup (só os diretórios locais). (3) **LGPD:** um cliente que pediu para apagar os dados depois da data de uma cópia volta numa restauração; as cópias mensais ficam 12 meses. (4) O serviço `backup` recebe todo o `.env.production` (B-6). (5) O passo do Google Drive (`ops:backup-gdrive-auth`) **não foi testado com conta real**. (6) O **dump do banco** fica em claro no temporário do servidor durante o backup (N-3); processo morto à força deixa o temporário até a próxima execução. (7) No PC do técnico, uma restauração morta à força (sem Ctrl+C) deixa o pacote decifrado no temporário até a próxima restauração (N-4); no Windows, com o arquivo preso pelo `pg_restore`, a limpeza pode não conseguir apagar (N3-3). (8) O arquivo da chave dentro de um link simbólico/junção para o projeto, ou com a extensão em maiúsculas, escapa da checagem (resíduo do A-2) |
| Onde | `scripts/ops/backup-keygen.ts`, `MANUAL_DO_DONO.md` (cap. 10), `src/modules/backup/backup.service.ts`, `src/modules/backup/restore.service.ts`, `src/modules/backup/temp-guard.ts`, `src/modules/backup/key-file.ts`, `docker-compose.prod.yml` (serviço `backup`), `scripts/ops/backup-gdrive-auth.ts` |
| Mitigação hoje | (1) duas cópias do arquivo (nunca na mesma conta do destino, no e-mail nem no servidor) e a senha no gerenciador; o teste de restauração a cada 3 meses só passa com a chave e a senha (a prontidão bloqueia sem ele); roteiro de troca de chave no Manual. (2) as imagens são do próprio dono e o provedor guarda com redundância; o Manual pede versionamento no bucket de imagens. (3) o Manual manda refazer os pedidos de apagamento depois de uma restauração; retenção escrita no §3 do desenho. (4) o serviço não abre porta e lê os arquivos só leitura; segredos já ficam fora do pacote. (5) o token com escopo errado é recusado pelo servidor. (6) o dump sai do disco antes do envio e a execução seguinte apaga sobras (só as com o formato e a marca do próprio processo, e com mais de 12 h — N3-5). (7) Ctrl+C e sinais apagam o temporário (tentando de novo; se não der, a tela manda "APAGUE esta pasta"); a restauração seguinte apaga sobras com mais de 6 h; o Manual manda apagar banco e pasta de teste. (8) `.gitignore`/`.dockerignore`/`export.sh` barram o padrão |
| Plano | (1) avaliar uma 2ª chave para um sócio ou contador, se o dono quiser; (2) sincronizar o bucket de imagens com o destino, se o dono quiser; (3) lista de apagamentos pendentes conferida no restore (pós-lançamento); (4) `env_file` só com as variáveis do backup quando o compose for revisto; (5) testar no 1º uso do dono; (6) `tmpfs` para o temporário ou o `pg_dump` direto na cifra (muda o formato do pacote — só com escrita em fila, N-5); (7)/(8) aceitos |
| Dono | Dono (1, 5) / Arquiteto (2–8) |
