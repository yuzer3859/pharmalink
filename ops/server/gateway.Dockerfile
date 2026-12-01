# Work 194: builds the three apps for the test server and serves them with Caddy (ops/server/Caddyfile).
# Build context: the repository root (compose.server.yml). gateway.Dockerfile.dockerignore keeps
# node_modules, build output and every .env* file out of it.

FROM node:22-bookworm-slim AS build
ARG PUBLIC_HOST
# Each app calls the API on its own address; Caddy forwards /api to the backend.
ENV VITE_API_BASE_URL=/api \
    VITE_PAYMENTS_TEST_MODE=true
WORKDIR /src

COPY app/package.json app/package-lock.json app/
COPY web/package.json web/package-lock.json web/
COPY driver/package.json driver/package-lock.json driver/
RUN cd app && npm ci --no-audit --no-fund \
 && cd ../web && npm ci --no-audit --no-fund \
 && cd ../driver && npm ci --no-audit --no-fund

COPY app app
COPY web web
COPY driver driver
RUN test -n "$PUBLIC_HOST" || (echo "PUBLIC_HOST is required" && exit 1)
RUN cd app && npm run build
# The console shows product pictures that ship with the customer app.
RUN cd web && VITE_CUSTOMER_APP_URL="https://${PUBLIC_HOST}" npm run build
RUN cd driver && npm run build

FROM caddy:2.8.4-alpine AS gateway
COPY ops/server/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/app/dist /srv/app
COPY --from=build /src/web/dist /srv/console
COPY --from=build /src/driver/dist /srv/driver
