# syntax=docker/dockerfile:1

# CLIENT Dockerfile: builds the Pkmn-Clash web app (Angular production build)
# and serves it with nginx, based on nginx:alpine. The dedicated online battle
# server has its own Dockerfile in server/Dockerfile.
#
# Build from the repository root. SERVER_URL is the public WebSocket endpoint
# of the battle server, baked into the bundle at build time (empty = the
# "Online" entry stays hidden, see src/environments/environment.prod.ts):
#
#   docker build -t pkmn-clash-client --build-arg SERVER_URL=wss://play.example.org/ws .
#
# The context is filtered by the root .dockerignore; it keeps public/assets,
# so fetch / generate the sprites, sounds and data (scripts/*.mjs) before the
# build, or the image ships without them.
#
# Runtime: nginx:alpine running as the unprivileged `nginx` user on port 8080
# (no root, no capabilities needed), pid and temp files in /tmp so the
# container can run read-only with a tmpfs on /tmp. Health check on /healthz.

# ---- 1. build: install deps, production build of the app ----
# Same pinned node:24-alpine as server/Dockerfile (renovate keeps it current).
FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: no install script runs; this also skips the root
# postinstall, which builds the Electron plugins (not part of the web app).
RUN npm ci --ignore-scripts
COPY . .
ARG SERVER_URL=""
# Write SERVER_URL into the production environment. Only ws:// / wss:// URLs
# without quotes or spaces are accepted, so the value cannot break the TS file.
RUN case "$SERVER_URL" in \
      "") ;; \
      *[\'\"\ \|\\]*) echo "SERVER_URL contains invalid characters" >&2; exit 1 ;; \
      ws://*|wss://*) ;; \
      *) echo "SERVER_URL must start with ws:// or wss://" >&2; exit 1 ;; \
    esac \
 && sed -i "s|serverUrl: '',|serverUrl: '${SERVER_URL}',|" src/environments/environment.prod.ts \
 && grep -q "serverUrl: '${SERVER_URL}'," src/environments/environment.prod.ts \
 && NG_CLI_ANALYTICS=false npx ng build --configuration production

# ---- 2. runtime: static files behind nginx ----
FROM nginx:alpine
COPY deploy/nginx/client-nginx.conf /etc/nginx/nginx.conf
# The image's default site is not used (the config above has its own server).
RUN rm -f /etc/nginx/conf.d/default.conf
COPY --from=build /app/www /usr/share/nginx/html
USER nginx
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
