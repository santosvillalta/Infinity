#!/usr/bin/env bash
# Sobe o runner já registrado. O registro é feito uma vez, de fora, com `docker exec … ./config.sh`
# (docs/00-comece-aqui/CI_LOCAL.md), para o token de registro nunca ficar gravado na configuração do contêiner.
set -euo pipefail
cd /actions-runner
until [ -f .runner ]; do
  echo "runner ainda não registrado; aguardando (docs/00-comece-aqui/CI_LOCAL.md)"
  sleep 10
done
exec ./run.sh
