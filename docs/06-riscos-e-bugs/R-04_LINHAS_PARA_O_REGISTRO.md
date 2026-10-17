# Linhas prontas para o RISK_REGISTER — backup fora do PC (R-04)

> A coordenação pediu (17/10/2026) para **não** mexer no `RISK_REGISTER.md` enquanto a fila de merges anda. Estas são as linhas
> para aplicar quando o PR do backup for aberto. Número novo só com reserva (próximo livre informado: R-136); onde aparece
> `R-1xx`, a coordenação põe o número reservado. Desenho: `docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md`.

## R-04 (atualizar a linha existente)

Coluna "Mitigação/Plano" passa a dizer:

> **Corrigido no código (PR do backup fora do PC):** `pnpm ops:backup-offsite` + serviço `backup` do compose (diário): banco numa
> foto só (`pg_dump --snapshot`, contagens na mesma foto) + anexos privados + imagens locais, num pacote cifrado com a chave
> **pública** do dono (o servidor não abre os backups), enviado para fora por porta (`s3` S3-compatível com `Content-MD5`, ou
> `gdrive` com `drive.file` e MD5 conferido); retenção 14/8/12 (ciclo de vida do provedor ou o próprio comando); auditoria
> `backup.offsite.*`; restauração `pnpm ops:backup-restore` em banco e pasta NOVOS, com contagens e SHA-256 conferidos e
> `backup.restore.verified`. Prontidão: `BACKUP_RESTORE` exige destino fora do servidor + chave pública + prova de ≤ 92 dias;
> `BACKUP_OFFSITE` exige backup com arquivos de ≤ 36 h e restauração verificada de ≤ 92 dias. **Falta (operação):** escolher o
> destino, gerar a chave, construir a imagem `tools` (cliente do PostgreSQL 16) e fazer o 1º teste de restauração com o dono.

Severidade: continua **Média/Alto** até o 1º teste de restauração em produção; depois, Baixa.

## R-1xx (novo, LOW) — imagens públicas no S3/R2 não entram no backup

| Coluna | Texto |
|---|---|
| Risco | **Imagens públicas no S3/R2 ficam só no bucket de imagens**: quando o S3/R2 está configurado, o backup fora do PC não copia as imagens de produto (só os diretórios locais) |
| Onde | `src/modules/backup/backup.service.ts` (só `UPLOAD_DIR` local e `PRIVATE_UPLOAD_DIR`); `src/modules/storage/storage.service.ts` |
| Mitigação hoje | as imagens são do próprio dono (podem ser reenviadas); o provedor guarda com redundância; o Manual pede o versionamento ligado no bucket de imagens |
| Plano | se o dono quiser, copiar o bucket de imagens para o destino do backup (sincronização entre buckets do provedor) |
| Dono | Arquiteto |

## R-1xx (novo, LOW) — Google Drive: a credencial do servidor consegue apagar o que ela criou

| Coluna | Texto |
|---|---|
| Risco | **Com o destino `gdrive`, quem invadir o servidor consegue apagar os backups** que o próprio sistema criou (a permissão `drive.file` permite apagar; o Drive não tem regra de ciclo de vida nem bloqueio de objeto) |
| Onde | `src/integrations/backup/gdrive/gdrive-backup-destination.ts`; retenção em modo `app` |
| Mitigação hoje | o sistema não lê o resto do Drive; o Manual recomenda o destino S3-compatível com credencial só de escrita e bloqueio de objeto; a lixeira do Drive guarda o apagado por 30 dias |
| Plano | se o dono escolher o Drive, avaliar uma 2ª cópia (S3) ou cópia manual mensal para um disco desligado |
| Dono | Arquiteto |

## R-1xx (novo, LOW) — perda da chave privada ou da senha torna os backups inúteis

| Coluna | Texto |
|---|---|
| Risco | **Sem o arquivo da chave privada E a senha, nenhum backup abre** (é o que protege os backups de quem invade o servidor) |
| Onde | `pnpm ops:backup-keygen`; `MANUAL_DO_DONO.md` (capítulo de backup) |
| Mitigação hoje | duas cópias do arquivo (pendrive + nuvem pessoal) e a senha no gerenciador de senhas; o teste de restauração a cada 3 meses só passa com a chave e a senha (a prontidão bloqueia sem ele) |
| Plano | — (risco aceito pelo desenho; revisar se o dono quiser uma 2ª chave para um sócio ou contador) |
| Dono | Dono |
