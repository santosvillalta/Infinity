#!/usr/bin/env bash
# Postgres EFÊMERO de um job do CI (verify-db, verify-e2e em .github/workflows/ci.yml; docs/00-comece-aqui/CI_LOCAL.md).
#
# Por que não o `services:` do GitHub: no runner do PC do dono (um contêiner `--network host` no Docker Desktop) a porta que o
# Docker SORTEIA para um serviço não é alcançável em 127.0.0.1 — só a porta fixa é (run 39098671985 do #84: P1001 em
# localhost:63147; reproduzido no PC). Aqui o Postgres roda na MESMA rede do runner (`--network host`), ouvindo SÓ em 127.0.0.1,
# numa porta livre da faixa 30000–31999 (o E2E usa 20000–29999 e o Docker sorteia de 32768 para cima): dois runners no mesmo PC
# não colidem, e o banco de teste não fica exposto ao Windows nem à rede (o `ports:` publicava em 0.0.0.0).
#
#   up   → sobe, espera aceitar conexões e grava DATABASE_URL e CI_PG_CONTAINER no $GITHUB_ENV
#   down → remove o contêiner do job (passo com `if: always()`, mesmo com o job falho ou cancelado)
set -euo pipefail

IMAGE="public.ecr.aws/docker/library/postgres:16"   # a mesma Docker Official Image de antes (ECR Public: sem rate limit do Hub)
# Segunda fonte (Arq 51 PR 2, 20/12/2026): o ECR Public também devolve "toomanyrequests" (3 jobs caíram assim num dia). Mesma imagem oficial
# (Docker Official Image `library/postgres`), mesma etiqueta, no Docker Hub. Só é usada se o ECR falhar todas as tentativas.
IMAGE_FALLBACK="docker.io/library/postgres:16"
PULL_TRIES=${PULL_TRIES:-5}          # por fonte
PULL_WAIT_FIRST=${PULL_WAIT_FIRST:-5}     # segundos; dobra a cada tentativa (5, 10, 20, 40): espera crescente, sem martelar o registro
PG_PORT_MIN=30000
PG_PORT_MAX=31999
MAX_LIFE="90m"   # teto de vida: um job morto à força não deixa o banco ligado (o contêiner do runner persiste entre jobs)
NAME="ci-pg-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-1}-${GITHUB_JOB:-job}"

port_free() { ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

# Quem responde em 127.0.0.1:$1 é o Postgres DESTE contêiner? O socket local (/var/run/postgresql) só existe dentro dele e o
# servidor só o cria depois de abrir a porta TCP; o system_identifier pelos dois caminhos tem de ser o mesmo. Sem isso, com a porta
# tomada por OUTRO Postgres entre a sondagem e o início (outro runner), o job apontaria para o banco do outro job (ensaio do #84).
own_server_on() {
  local q="select system_identifier from pg_control_system()" local_id tcp_id
  local_id=$(docker exec "$NAME" psql -h /var/run/postgresql -p "$1" -U infinity -d infinity_store_test -tAc "$q" 2>/dev/null) || return 1
  tcp_id=$(docker exec -e PGPASSWORD=infinity "$NAME" psql -h 127.0.0.1 -p "$1" -U infinity -d infinity_store_test -tAc "$q" 2>/dev/null) || return 1
  [ -n "$local_id" ] && [ "$local_id" = "$tcp_id" ]
}

# Baixa a imagem ANTES do `docker run` (que baixaria sem nova tentativa): até PULL_TRIES vezes no ECR, com espera crescente; se todas
# falharem, as mesmas tentativas no Docker Hub. Imagem já presente no runner = nada a baixar. Escolhe IMAGE = a fonte que respondeu.
pull_image() {
  local src wait try
  for src in "$IMAGE" "$IMAGE_FALLBACK"; do
    if docker image inspect "$src" >/dev/null 2>&1; then IMAGE="$src"; return 0; fi
    wait=$PULL_WAIT_FIRST
    for try in $(seq 1 "$PULL_TRIES"); do
      if docker pull --quiet "$src" >/dev/null; then IMAGE="$src"; echo "imagem do Postgres: $src (tentativa $try)"; return 0; fi
      if [ "$try" -lt "$PULL_TRIES" ]; then echo "::warning::docker pull $src falhou (tentativa $try de $PULL_TRIES); nova tentativa em ${wait}s"; sleep "$wait"; wait=$((wait * 2)); fi
    done
    echo "::warning::$src indisponível depois de $PULL_TRIES tentativas"
  done
  echo "::error::não deu para baixar a imagem do Postgres ($IMAGE nem $IMAGE_FALLBACK)"
  return 1
}

up() {
  local env_file="${GITHUB_ENV:?GITHUB_ENV ausente: este script roda dentro do GitHub Actions}"
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  pull_image
  for _attempt in 1 2 3 4 5; do
    local p=$((PG_PORT_MIN + RANDOM % (PG_PORT_MAX - PG_PORT_MIN + 1)))
    port_free "$p" || continue
    docker run -d --rm --name "$NAME" --label infinity-ci-pg=1 --network host \
      -e POSTGRES_USER=infinity -e POSTGRES_PASSWORD=infinity -e POSTGRES_DB=infinity_store_test \
      --entrypoint timeout "$IMAGE" "$MAX_LIFE" docker-entrypoint.sh postgres -c port="$p" -c listen_addresses=127.0.0.1 >/dev/null
    for _ in $(seq 1 90); do
      # outro runner tomou a porta entre a sondagem e o início: o Postgres sai (e o --rm o apaga) → tenta outra porta
      [ "$(docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null)" = "true" ] || break
      if own_server_on "$p"; then
        { echo "DATABASE_URL=postgresql://infinity:infinity@127.0.0.1:$p/infinity_store_test"; echo "CI_PG_CONTAINER=$NAME"; } >> "$env_file"
        echo "Postgres do job em 127.0.0.1:$p (contêiner $NAME)"
        return 0
      fi
      sleep 1
    done
    docker rm -f "$NAME" >/dev/null 2>&1 || true
  done
  echo "::error::não deu para subir o Postgres do job (porta livre na faixa $PG_PORT_MIN-$PG_PORT_MAX)"
  return 1
}

down() {
  local name="${CI_PG_CONTAINER:-$NAME}"
  if docker inspect "$name" >/dev/null 2>&1; then docker rm -f "$name" >/dev/null && echo "Postgres do job removido ($name)"
  else echo "nada a remover ($name)"; fi
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  *) echo "uso: $0 up|down" >&2; exit 2 ;;
esac
