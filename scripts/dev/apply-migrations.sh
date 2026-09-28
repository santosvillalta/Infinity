#!/usr/bin/env bash
# Aplica as migrations SQL na ordem, via psql, em ambientes onde o schema-engine do Prisma não está disponível
# (sandbox sem acesso a binaries.prisma.sh). Em máquinas normais use `pnpm db:migrate`.
set -euo pipefail
: "${DATABASE_URL:?defina DATABASE_URL}"
for f in $(ls -d prisma/migrations/*/ | sort); do
  name=$(basename "$f")
  applied=$(psql "$DATABASE_URL" -tAc "select 1 from _local_migrations where name='$name'" 2>/dev/null || true)
  if [ "$applied" = "1" ]; then echo "skip $name"; continue; fi
  psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -c "create table if not exists _local_migrations(name text primary key, applied_at timestamptz default now())" >/dev/null
  psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -f "$f/migration.sql"
  psql "$DATABASE_URL" -q -c "insert into _local_migrations(name) values ('$name')"
  echo "applied $name"
done
