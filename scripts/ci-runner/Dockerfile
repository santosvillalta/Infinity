# Máquina de testes (CI) no PC do dono: runner self-hosted do GitHub Actions num contêiner Linux dedicado.
# O workflow é o mesmo (.github/workflows/ci.yml); muda só ONDE ele roda. Instalação, uso e reversão:
# docs/00-comece-aqui/CI_LOCAL.md.
FROM public.ecr.aws/docker/library/ubuntu:24.04

# versão oficial de github.com/actions/runner, conferida pelo SHA-256 publicado na release (depois o runner se atualiza
# sozinho, pelo mecanismo do próprio GitHub)
ARG RUNNER_VERSION=2.337.0
ARG RUNNER_SHA256=70920811a4f8ad4328818682bca5c6469c1c942fab52448868071d0063816613

ENV DEBIAN_FRONTEND=noninteractive
# o que o ci.yml presume de um runner do GitHub: sudo (apt-get), git (checkout), curl, openssl (segredos efêmeros) e o
# docker CLI (contêiner de serviço do Postgres, criado no Docker do PC pelo socket montado)
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git jq sudo tar gzip zip unzip openssl docker.io \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /actions-runner
RUN curl -fsSL -o runner.tgz "https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz" \
 && echo "${RUNNER_SHA256}  runner.tgz" | sha256sum -c - \
 && tar xzf runner.tgz && rm runner.tgz \
 && ./bin/installdependencies.sh \
 && rm -rf /var/lib/apt/lists/*

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
# contêiner dedicado ao CI: o runner roda como root dentro dele (o ci.yml usa sudo apt-get, como no runner do GitHub)
ENV RUNNER_ALLOW_RUNASROOT=1
ENTRYPOINT ["/entrypoint.sh"]
