# PharmaLink customer app image, for the hosted staging stack (compose.coolify.yml).
# Not a production artifact: no CDN, no cache-busting strategy beyond Vite's hashed assets.
#
# Stages:
#   build   - `npm ci` from the committed lockfile, then `npm run build` (vite build).
#   runtime - unprivileged nginx serving dist/ on port 8080, with SPA fallback to index.html.
#
# Build-time settings are baked in (Vite inlines import.meta.env), so changing them means a rebuild.

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# The backend's public URL as the browser sees it. Empty falls back to http://localhost:3000.
ARG VITE_API_BASE_URL=
# `true` shows the test-payment controls at checkout (mock payments on staging).
ARG VITE_PAYMENTS_TEST_MODE=false
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_PAYMENTS_TEST_MODE=${VITE_PAYMENTS_TEST_MODE}
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
