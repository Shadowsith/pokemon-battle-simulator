# syntax=docker/dockerfile:1

# Multi-stage build for the dedicated online battle server (M1, guest mode).
# Build from the repository root, because the server bundles the shared engine
# from src/app/core and reads the generated learnsets from public/assets/data:
#
#   docker build -f server/Dockerfile -t pkmn-clash-server .
#
# Runtime: node:24-alpine pinned to its registry digest (all three stages,
# REVIEW-OS-A-security #4; digest of the node:24-alpine OCI index looked up via
# https://registry-1.docker.io on 2026-12-13; renovate.json pinDigests keeps it
# current). The server's engines field requires Node >= 24. Non-root, tini as
# PID 1, health check on GET /healthz.

# ---- 1. build: install all deps, bundle server + shared engine with esbuild ----
FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS build
WORKDIR /app
# Root manifest first: the shared engine under src/app/core resolves its
# packages (@pkmn/sim, @angular/core, rxjs, valibot) from the repo root's
# node_modules, both while bundling and while CI type-checks.
COPY package.json package-lock.json ./
COPY server/package.json server/package-lock.json ./server/
# --ignore-scripts: no install script of any dependency runs during the build.
RUN npm ci --ignore-scripts \
 && npm ci --ignore-scripts --prefix server
COPY server ./server
COPY src/app/core ./src/app/core
# One ESM bundle; npm packages stay external (installed in stage 2). The
# TypeScript check runs in CI (.github/workflows/server.yml), not here, so
# that in-flight type errors of parallel work cannot block the image build.
RUN npm run --prefix server build

# ---- 2. deps: production dependencies only ----
FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS deps
WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
RUN npm ci --omit=dev --ignore-scripts --prefix server \
 && npm cache clean --force

# ---- 3. runtime: small, non-root, no build tools ----
FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
# The runtime only runs `node`: the npm / corepack copies bundled with the base
# image are removed (their vendored dependencies, e.g. tar, carry the image's
# only HIGH findings in the Trivy scan). `apk upgrade` pulls Alpine's security
# fixes that the pinned base image predates (e.g. busybox CVE-2026-124747).
RUN apk upgrade --no-cache \
 && apk add --no-cache tini \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
ENV NODE_ENV=production \
    PORT=8787 \
    LOG_LEVEL=info \
    DATA_DIR=/app/data \
    DATABASE_FILE=/app/var/pkmn-clash.db
WORKDIR /app
COPY --from=deps --chown=node:node /app/server/node_modules ./node_modules
COPY --from=build --chown=node:node /app/server/dist ./dist
# The migrations `main.ts` applies before it listens (drizzle-kit output,
# resolved by src/db/database.ts as `<cwd>/drizzle` in the bundle layout).
COPY --from=build --chown=node:node /app/server/drizzle ./drizzle
# The only data file the server reads (server/src/room/room-dex.ts looks it up
# as $DATA_DIR/assets/data/learnsets-gen6.json). Kept out of /app/var, which is
# the mount point of the database volume.
COPY --chown=node:node public/assets/data/learnsets-gen6.json ./data/assets/data/learnsets-gen6.json
# Writable database directory. The container runs read-only (compose), so this
# is the one path that needs a volume; `node` owns it in the image, so a fresh
# named volume inherits the ownership.
RUN mkdir -p /app/var && chown node:node /app/var
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "--enable-source-maps", "dist/main.js"]
