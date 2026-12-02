# PharmaLink operations portal image, for the LOCAL staging rehearsal (ops/staging/README.md).
# Not a production artifact: no TLS, no CDN, no cache-busting strategy beyond Vite's hashed assets.
#
# Stages:
#   build   - `npm ci` from the committed lockfile, then `npm run build` (tsc -b + vite build).
#   runtime - unprivileged nginx serving dist/ on port 8080, with SPA fallback to index.html.
#
# The backend URL is baked in at build time (Vite inlines import.meta.env), so changing it
# means rebuilding: `docker compose ... up -d --build web`.

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# The URL the *browser* uses to reach the backend, i.e. the host-published port, not the
# container name. Empty falls back to http://localhost:3000 (src/config/env.ts).
ARG VITE_API_BASE_URL=
# The customer app's public URL: the console shows product pictures that ship with it.
# Empty falls back to http://localhost:5173 (src/config/env.ts).
ARG VITE_CUSTOMER_APP_URL=
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_CUSTOMER_APP_URL=${VITE_CUSTOMER_APP_URL}
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
