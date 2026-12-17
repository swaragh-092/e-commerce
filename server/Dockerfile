FROM clamav/clamav:1.4 AS clamav-signatures

FROM node:20-alpine AS base
WORKDIR /app/server
# sharp (libvips) needs libc6-compat on Alpine
RUN apk add --no-cache libc6-compat ffmpeg
COPY server/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM base AS production
ENV NODE_ENV=production
RUN apk add --no-cache clamav-scanner clamav-libunrar \
    && printf '%s\n' 'DatabaseDirectory /var/lib/clamav' 'DatabaseOwner node' \
       'DatabaseMirror database.clamav.net' 'Checks 12' > /etc/clamav/freshclam.conf
COPY --from=clamav-signatures --chown=node:node /var/lib/clamav/ /var/lib/clamav/
RUN chown node:node /var/lib/clamav
# Build context is the repo root (see docker-compose.yml), so that
# server code + shared/ + config/ keep the same relative layout as local dev.
# Previously only src/ + index.js were copied, which crashed the container
# with "Cannot find module" for shared/, config/default.json, migrations/
# and public/no-image.png.
COPY server/src/ ./src/
COPY server/index.js ./
COPY server/migrations/ ./migrations/
COPY server/seeders/ ./seeders/
COPY server/.sequelizerc ./
COPY server/public/ ./public/
COPY shared/ /app/shared/
COPY config/ /app/config/
COPY demo-orbis-seeds-v1-html/ /app/demo-orbis-seeds-v1-html/
RUN mkdir -p /app/server/uploads && chown -R node:node /app
USER node
RUN printf '%s\n' 'Digital download scanner smoke test' | clamscan --no-summary --alert-exceeds-max=yes -
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 CMD wget -qO- http://localhost:5000/health || exit 1
CMD ["sh", "-c", "freshclam --daemon --foreground & exec node index.js"]
