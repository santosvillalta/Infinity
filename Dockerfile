# syntax=docker/dockerfile:1.7
# Etapa 22 — imagem de produção reproduzível. Provedor de hospedagem ainda NÃO definido: a imagem é portátil.
# Targets:
#   app    → Next.js standalone (`node server.js`), sem código-fonte nem devDependencies
#   tools  → dependências completas + fonte: migrations (`prisma migrate deploy`), bootstrap do admin, jobs, readiness
ARG NODE_VERSION=22.12.0

FROM node:${NODE_VERSION}-bookworm-slim AS base
# COREPACK_HOME fora do $HOME do root: o pnpm preparado aqui precisa ser usável pelo usuário sem privilégio do estágio
# `tools` (worker e migrations rodam `pnpm …` como `app`; antes: EACCES ao tentar baixar o pnpm de novo em /home/app)
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1 COREPACK_HOME=/opt/corepack COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# R-141: o Prisma escolhe o motor pela versão do OpenSSL que acha no sistema. Sem openssl aqui, o `prisma generate` (deps/build)
# gera o motor 1.1.x e o estágio `tools` (que ganha a libssl3 com o postgresql-client) procura o 3.0.x → worker, backup, seed e
# prontidão sem motor. Com o openssl ANTES do 1º `pnpm install`, a geração e a execução detectam o mesmo 3.0.x.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
# corepack 0.29.x (embutido no Node 22.12.0) não conhece as chaves de assinatura atuais do npm ("Cannot find matching
# keyid") e o pnpm não instala; 0.31.0 conhece. Versão FIXA, verificação de assinatura mantida.
RUN npm install -g corepack@0.31.0 && corepack enable && corepack prepare pnpm@9.15.9 --activate && chmod -R a+rX /opt/corepack
# depois de preparado, o corepack não baixa mais nada: versão do pnpm diferente da do package.json = erro claro, não download
ENV COREPACK_ENABLE_NETWORK=0
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
COPY prisma ./prisma
# patch do Next (#418, R-41): o pnpm o aplica durante o install e falha (ENOENT) sem a pasta
COPY patches ./patches
# lockfile congelado = instalação reproduzível; postinstall roda `prisma generate`
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
# `public/` não existe no repositório (o git não guarda pasta vazia) e o estágio `app` a copia: garante a pasta
RUN mkdir -p public
# O build NÃO acessa o banco (sitemap/robots são dinâmicos). NEXT_PUBLIC_SITE_URL é embutido no bundle:
# passe o domínio real no build de produção (A6); o padrão mantém o site em modo noindex.
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} NODE_ENV=production
# o build não acessa o banco, mas `lib/db` exige DATABASE_URL ao ser importado: endereço INVÁLIDO de propósito (porta 1 —
# qualquer consulta falharia na hora), só neste comando; nada de segredo ou banco real fica na imagem (mesma ideia do CI)
RUN export DATABASE_URL=postgresql://build:build@127.0.0.1:1/none && pnpm prisma generate && pnpm build

FROM node:${NODE_VERSION}-bookworm-slim AS app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 UPLOAD_DIR=/data/uploads PRIVATE_UPLOAD_DIR=/data/private
WORKDIR /app
# R-141: a imagem do app é nova (não herda do base): o mesmo openssl, para o Prisma detectar o 3.0.x gerado no build
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
RUN groupadd -r app && useradd -r -g app app && mkdir -p /data/uploads /data/private && chown -R app:app /data && chmod 700 /data/private
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE 3000
VOLUME ["/data/uploads", "/data/private"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# server.js do Next trata SIGTERM (desligamento gracioso); use `init: true`/tini no orquestrador.
CMD ["node", "server.js"]

FROM deps AS tools
ENV NODE_ENV=production
# R-04 (backup fora do PC, serviço `backup` do compose): pg_dump/pg_restore do PostgreSQL 16 — o MESMO major do banco (o Debian
# bookworm só traz o 15, que recusa um servidor 16). Repositório oficial PGDG; a chave de assinatura é conferida pela impressão
# digital publicada (B97B 0AFC AA1A 47F0 44F2 44A0 7FCC 7D46 ACCC 4CF8) antes de entrar no apt. curl e gnupg saem no fim.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
 && curl -fsSL -o /tmp/pgdg.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
 && gpg --show-keys --with-colons /tmp/pgdg.asc | grep -q '^fpr:::::::::B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8:$' \
 && install -d /usr/share/postgresql-common/pgdg && mv /tmp/pgdg.asc /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
 && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
 && apt-get update && apt-get install -y --no-install-recommends postgresql-client-16 \
 && apt-get purge -y curl gnupg && apt-get autoremove -y && rm -rf /var/lib/apt/lists/* \
 && pg_dump --version | grep -q ' 16\.'
COPY . .
RUN groupadd -r app && useradd -r -g app app && chown -R app:app /app
USER app
CMD ["pnpm", "jobs:run"]
