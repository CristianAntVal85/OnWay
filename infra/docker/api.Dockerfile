# syntax=docker/dockerfile:1
# Imagen de la API y de sus órdenes de un solo uso (migrate, seed). Contexto: la raíz del repositorio.
#   docker build -f infra/docker/api.Dockerfile -t onway/api .

ARG NODE_IMAGE=node:24.22.2-alpine3.24

FROM ${NODE_IMAGE} AS build
ENV CI=true COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

# Primero solo los manifiestos: la instalación se reutiliza mientras no cambien las dependencias.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/geo/package.json packages/geo/
COPY packages/i18n/package.json packages/i18n/
RUN --mount=type=cache,id=onway-pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter "@onway/api..."

COPY tsconfig.base.json ./
COPY packages/contracts packages/contracts
COPY packages/geo packages/geo
COPY apps/api apps/api
RUN pnpm --filter "@onway/api..." build
# Solo dependencias de producción y lo compilado (apps/api/package.json "files": ["dist"]).
RUN pnpm --filter @onway/api deploy --prod /out

# Servicio `routing-data` (H3, un solo uso): lo compilado de la API más osmium (recorte de la red de caminos) y curl. Es Debian y no
# Alpine porque Alpine 3.24 no trae `osmium-tool`; lo compilado es JavaScript puro, así que no depende de la libc. Va antes de
# `runtime` porque la etapa por defecto de `docker build` es la última.
FROM node:24.22.2-bookworm-slim AS routing-data
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends osmium-tool curl ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir /routing && chown node:node /routing
COPY --from=build --chown=node:node /out/ ./
COPY --chmod=755 infra/routing/prepare.sh /app/prepare.sh
USER node
CMD ["sh", "/app/prepare.sh"]

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/ ./
# Migraciones 0002-0012 (la 0001 la aplica el arranque de la base de datos como superusuario)
# y datos de demostración ficticios (R-10): sin secretos ni hashes.
COPY --chown=node:node db/migrations db/migrations
COPY --chown=node:node data/seed/demo.json data/seed/demo.json
COPY --chown=node:node data/seed/gpx data/seed/gpx
COPY --chown=node:node data/seed/public-demo data/seed/public-demo
ENV MIGRATIONS_DIR=/app/db/migrations SEED_FILE=/app/data/seed/demo.json
# Carpeta de los archivos subidos (GPX/KML): el volumen `files` del compose se monta aquí y hereda el dueño `node`. Es lo único que la API escribe además de /tmp.
RUN mkdir /files && chown node:node /files && chmod 700 /files
ENV FILES_DIR=/files
USER node
EXPOSE 3000
CMD ["node", "dist/src/main.js"]
