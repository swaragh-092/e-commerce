FROM node:20-alpine AS builder
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/index.html client/vite.config.js ./
COPY client/public/ ./public/
COPY client/src/ ./src/
COPY client/workshop/ ./workshop/
COPY shared/ /app/shared/
COPY scripts/generate-react-themes.mjs /app/scripts/
# Vite bakes VITE_* at build time. Forward API URL and masked admin prefix.
ARG VITE_API_URL=/api
ARG VITE_APP_URL=
ARG ADMIN_ROUTE_PREFIX=/api/admin
ARG VITE_ADMIN_ROUTE_PREFIX=
RUN if [ -z "$VITE_ADMIN_ROUTE_PREFIX" ] && [ -n "$ADMIN_ROUTE_PREFIX" ]; then \
      PREFIX="${ADMIN_ROUTE_PREFIX#/api/}"; \
      PREFIX="${PREFIX#/}"; \
      VITE_ADMIN_ROUTE_PREFIX="$PREFIX"; \
    fi; \
    export VITE_API_URL="${VITE_API_URL:-/api}" \
           VITE_APP_URL="${VITE_APP_URL:-}" \
           VITE_ADMIN_ROUTE_PREFIX="${VITE_ADMIN_ROUTE_PREFIX:-admin}"; \
    npm run build

FROM nginx:alpine
COPY --from=builder /app/client/dist /usr/share/nginx/html
COPY client/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
