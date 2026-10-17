# Linhas prontas para o RISK_REGISTER — backup fora do PC (R-04)

> A coordenação pediu (17/10/2026) para **não** mexer no `RISK_REGISTER.md` enquanto a fila de merges anda. Estas são as linhas
> para aplicar quando o PR do backup for aberto. Números **reservados pela coordenação** para este pacote: **R-136** e **R-137**
> (17/10/2026, revisão de `f4502d3`). Desenho: `docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md` (§10 = revisão independente).

## R-04 (atualizar a linha existente)

Coluna "Mitigação/Plano" passa a dizer:

> **Corrigido no código (PR do backup fora do PC):** `pnpm ops:backup-offsite` + serviço `backup` do compose (diário): banco numa
> foto só (`pg_dump --snapshot`, contagens na mesma foto) + anexos privados + imagens locais, num pacote cifrado **em fluxo** com a
> chave **pública** do dono (o servidor não abre os backups; nada fica em claro no disco; espaço livre conferido antes), enviado para
> fora por porta: `s3` S3-compatível com `Content-MD5` e `If-None-Match: *` (o provedor recusa gravar por cima de um nome que já
> existe), ou `gdrive` só com o escopo `drive.file` (token com escopo maior é recusado) e MD5 conferido; retenção 14/8/12 (ciclo de
> vida do provedor ou o próprio comando, que no Drive manda para a lixeira e ignora nomes com data no futuro); auditoria
> `backup.offsite.*` com SHA-256 e `keyId` da chave. **Destino:** no `s3`, bucket só de backup com **versionamento + bloqueio de
> objeto** (≥ 30 dias) e credencial sem apagar nem trocar versões, conferidos e declarados (`BACKUP_PROTECTION_DECLARED_AT` + `_BY`);
> sem a declaração, BLOQUEADO; o `gdrive` fica em AVISO (R-136). **Chave:** `pnpm ops:backup-keygen` no computador do dono, recusa
> caminho dentro de um repositório git, arquivo `.chave-backup` (bloqueado no `.gitignore`, `.dockerignore` e `export.sh`, que aborta
> também com o conteúdo do arquivo), senha gerada (ou própria de 16+), scrypt N=2^17. **Restauração** no computador do dono/técnico,
> nunca no servidor: `pnpm ops:backup-restore` em banco e pasta NOVOS, recusa papel superusuário e banco com objetos ou igual ao de
> origem, mostra data/SHA-256/`keyId` e pede SIM, `pg_restore --single-transaction`, SHA-256 de tudo e contagens conferidos, e
> imprime um **recibo** sem segredo; no servidor, `pnpm ops:backup-proof <recibo>` grava `backup.restore.verified` só se SHA e
> `keyId` baterem com um `backup.offsite.succeeded` da loja (linhas > 0, recibo ≤ 7 dias). **Prontidão:** `BACKUP_RESTORE` exige
> destino fora do servidor + chave pública + declaração de proteção + prova ≤ 92 dias; `BACKUP_OFFSITE` exige backup com arquivos
> ≤ 36 h e `keyId` da `BACKUP_PUBLIC_KEY` = do último backup = da prova (trocar a chave pública bloqueia na hora), prova com linhas
> e de backup gravado até 14 dias antes. Revisão independente de `f4502d3` (Revisor 2): A-1, A-2, M-1..M-7 e baixas corrigidos
> (§10 do desenho). **Falta (operação):** escolher o destino e declarar a proteção, gerar a chave, construir a imagem `tools`
> (cliente do PostgreSQL 16) e fazer o 1º teste de restauração com o dono.

Severidade: continua **Média/Alto** até o 1º teste de restauração com o destino real; depois, Baixa.

## R-136 (novo, MÉDIO) — quem protege as cópias de um invasor do servidor é o provedor; a origem do pacote não é assinada

| Coluna | Texto |
|---|---|
| Risco | **Quem invadir o servidor tem a credencial do destino.** No `s3`, as cópias só resistem se o bucket tiver versionamento + bloqueio de objeto e a credencial não puder apagar nem trocar versões — isso é configuração do provedor, que o app não consegue conferir sozinho (só a declaração `BACKUP_PROTECTION_DECLARED_*`). No **Google Drive** não existe bloqueio: a permissão `drive.file` deixa mandar para a lixeira e apagar de vez o que o sistema criou. E o pacote **não é assinado**: quem tem a chave pública (ela fica no servidor) consegue montar um `.ibk` falso que abre normalmente |
| Onde | `src/integrations/backup/s3/s3-backup-destination.ts`, `src/integrations/backup/gdrive/gdrive-backup-destination.ts`, `src/modules/backup/config.ts` (`BACKUP_RESTORE`), `src/modules/backup/restore.service.ts` |
| Mitigação hoje | `If-None-Match: *` (nunca grava por cima); declaração obrigatória (sem ela, BLOQUEADO); Drive no máximo em AVISO, com o texto "não resiste a quem invadir o servidor" no Manual e na prontidão; envio errado e retenção no Drive vão para a lixeira, não apagam; a restauração mostra SHA-256, data e `keyId` antes de restaurar, recusa papel superusuário (um pacote forjado não executa comandos no servidor do banco) e usa `--single-transaction`; a prova só vale se o SHA estiver na auditoria da loja |
| Plano | assinatura Ed25519 do manifesto com uma chave de assinatura do servidor (protege só contra quem tem o destino mas não o servidor; avaliar depois do lançamento); se o dono escolher o Drive, uma 2ª cópia (S3 com bloqueio) ou cópia manual mensal num disco desligado |
| Dono | Arquiteto |

## R-137 (novo, BAIXO) — limites aceitos do backup fora do PC

| Coluna | Texto |
|---|---|
| Risco | (1) **Sem o arquivo da chave E a senha, nenhum backup abre** — nem para o dono. (2) **Imagens públicas no S3/R2** não entram no backup (só os diretórios locais). (3) **LGPD:** um cliente que pediu para apagar os dados depois da data de uma cópia volta numa restauração; as cópias mensais ficam 12 meses. (4) O serviço `backup` recebe todo o `.env.production` (B-6). (5) O passo do Google Drive (`ops:backup-gdrive-auth`) **não foi testado com conta real** |
| Onde | `scripts/ops/backup-keygen.ts`, `MANUAL_DO_DONO.md` (cap. 10), `src/modules/backup/backup.service.ts`, `docker-compose.prod.yml` (serviço `backup`), `scripts/ops/backup-gdrive-auth.ts` |
| Mitigação hoje | (1) duas cópias do arquivo (nunca na mesma conta do destino, no e-mail nem no servidor) e a senha no gerenciador; o teste de restauração a cada 3 meses só passa com a chave e a senha (a prontidão bloqueia sem ele). (2) as imagens são do próprio dono e o provedor guarda com redundância; o Manual pede versionamento no bucket de imagens. (3) o Manual manda refazer os pedidos de apagamento depois de uma restauração; retenção escrita no §3 do desenho. (4) o serviço não abre porta e lê os arquivos só leitura; segredos já ficam fora do pacote. (5) o token com escopo errado é recusado pelo servidor |
| Plano | (1) avaliar uma 2ª chave para um sócio ou contador, se o dono quiser; (2) sincronizar o bucket de imagens com o destino, se o dono quiser; (3) lista de apagamentos pendentes conferida no restore (pós-lançamento); (4) `env_file` só com as variáveis do backup quando o compose for revisto; (5) testar no 1º uso do dono |
| Dono | Dono (1, 5) / Arquiteto (2–4) |
