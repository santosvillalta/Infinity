#!/usr/bin/env bash
# Backup lógico do PostgreSQL (formato custom, comprimido) com retenção. Etapa 22.
# Uso: DATABASE_URL=... BACKUP_DIR=/backups RETENTION_DAYS=14 bash scripts/ops/backup.sh
# Agende diariamente (cron/systemd timer/agendador do provedor) e copie BACKUP_DIR para fora da máquina.
set -euo pipefail
: "${DATABASE_URL:?defina DATABASE_URL}"
# SÓ DESENVOLVIMENTO (2ª passada da revisão final, B-2): o dump sai SEM cifra. Recusa — antes de qualquer pg_dump — produção,
# homologação e banco fora desta máquina (no servidor o banco é o serviço `db` do compose). No servidor, o backup é o cifrado:
# `pnpm ops:backup-offsite` (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md). Trava contra engano: quem controla as variáveis
# consegue contornar.
refuse() { echo "Recusado: $1. O backup.sh grava o banco SEM cifra e é só para desenvolvimento. No servidor use: pnpm ops:backup-offsite" >&2; exit 3; }
for v in "${APP_ENV:-}" "${NODE_ENV:-}"; do case "$v" in production|homologation) refuse "ambiente '$v'";; esac; done
# host: tira esquema, query e caminho ANTES; o usuário/senha termina no ÚLTIMO "@" do trecho que sobrou; vários hosts (vírgula)
# recusa; host vazio (socket) só com PGHOST vazio, localhost ou caminho de socket (/…) — o pg_dump recebe --host=$PGHOST
authority="${DATABASE_URL#*://}"; authority="${authority%%\?*}"; authority="${authority%%#*}"; authority="${authority%%/*}"
db_host="${authority##*@}"
case "$db_host" in *,*) refuse "vários hosts na URL";; esac
case "$db_host" in \[*\]*) db_host="${db_host%%]*}]";; *) db_host="${db_host%%:*}";; esac
db_host="$(printf '%s' "$db_host" | tr '[:upper:]' '[:lower:]')"
case "$db_host" in localhost|127.0.0.1|\[::1\]|"") ;; *) refuse "o banco não está nesta máquina";; esac
case "${PGHOST:-}" in ""|localhost|127.0.0.1|::1|/*) ;; *) refuse "PGHOST aponta para outra máquina";; esac
umask 077                                              # o arquivo do dump fica legível só para o dono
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
