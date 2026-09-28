#!/usr/bin/env bash
# Backup lógico do PostgreSQL (formato custom, comprimido) com retenção. Etapa 22.
# Uso: DATABASE_URL=... BACKUP_DIR=/backups RETENTION_DAYS=14 bash scripts/ops/backup.sh
# Agende diariamente (cron/systemd timer/agendador do provedor) e copie BACKUP_DIR para fora da máquina.
set -euo pipefail
: "${DATABASE_URL:?defina DATABASE_URL}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$BACKUP_DIR/infinity_store_${STAMP}.dump"
# sem a query string (?host=...) que o pg_dump não entende; o host de socket vai em PGHOST se necessário
pg_dump --format=custom --no-owner --no-privileges --file="$FILE.partial" "${DATABASE_URL%%\?*}" ${PGHOST:+--host="$PGHOST"}
mv "$FILE.partial" "$FILE"
pg_restore --list "$FILE" > /dev/null   # valida que o arquivo é legível
find "$BACKUP_DIR" -name 'infinity_store_*.dump' -type f -mtime "+$RETENTION_DAYS" -delete
echo "backup ok: $(basename "$FILE") ($(du -h "$FILE" | cut -f1)); retenção ${RETENTION_DAYS} dias"
