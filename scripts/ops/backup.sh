#!/usr/bin/env bash
# Backup lógico do PostgreSQL (formato custom, comprimido) com retenção. Etapa 22.
# Uso: DATABASE_URL=... BACKUP_DIR=/backups RETENTION_DAYS=14 bash scripts/ops/backup.sh
# Agende diariamente (cron/systemd timer/agendador do provedor) e copie BACKUP_DIR para fora da máquina.
set -euo pipefail
: "${DATABASE_URL:?defina DATABASE_URL}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
# LGPD D-11 (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §4): nenhum backup passa de 12 meses — número inteiro de 0 a 365
if ! [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]] || [ "$RETENTION_DAYS" -gt 365 ]; then
  echo "RETENTION_DAYS deve ser um número de 0 a 365 (LGPD: backup no máximo 12 meses)" >&2; exit 2
fi
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$BACKUP_DIR/infinity_store_${STAMP}.dump"
# sem a query string (?host=...) que o pg_dump não entende; o host de socket vai em PGHOST se necessário
pg_dump --format=custom --no-owner --no-privileges --file="$FILE.partial" "${DATABASE_URL%%\?*}" ${PGHOST:+--host="$PGHOST"}
mv "$FILE.partial" "$FILE"
pg_restore --list "$FILE" > /dev/null   # valida que o arquivo é legível
find "$BACKUP_DIR" -name 'infinity_store_*.dump' -type f -mtime "+$RETENTION_DAYS" -delete
echo "backup ok: $(basename "$FILE") ($(du -h "$FILE" | cut -f1)); retenção ${RETENTION_DAYS} dias"
