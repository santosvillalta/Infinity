# syntax=docker/dockerfile:1.7
# Etapa 22 — imagem de produção reproduzível. Provedor de hospedagem ainda NÃO definido: a imagem é portátil.
# Targets:
#   app    → Next.js standalone (`node server.js`), sem código-fonte nem devDependencies
#   tools  → dependências completas + fonte: migrations (`prisma migrate deploy`), bootstrap do admin, jobs, readiness
ARG NODE_VERSION=22.12.0

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
COPY prisma ./prisma
# lockfile congelado = instalação reproduzível; postinstall roda `prisma generate`
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
# O build NÃO acessa o banco (sitemap/robots são dinâmicos). NEXT_PUBLIC_SITE_URL é embutido no bundle:
# passe o domínio real no build de produção (A6); o padrão mantém o site em modo noindex.
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} NODE_ENV=production
RUN pnpm prisma generate && pnpm build

FROM node:${NODE_VERSION}-bookworm-slim AS app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 UPLOAD_DIR=/data/uploads PRIVATE_UPLOAD_DIR=/data/private
WORKDIR /app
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
COPY . .
RUN groupadd -r app && useradd -r -g app app && chown -R app:app /app
USER app
CMD ["pnpm", "jobs:run"]
