# ---- build the PWA ----
FROM node:22-bookworm-slim AS web
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# ---- litestream (continuous SQLite backups; multi-arch: amd64 + arm64) ----
FROM litestream/litestream:0.3.13 AS litestream

# ---- server ----
FROM node:22-bookworm-slim
WORKDIR /app/server
# System CA certificates: Litestream (Go) needs them to talk HTTPS to R2/S3
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=8080 DB_PATH=/data/esplora.db WEB_DIST=/app/web/dist
COPY --from=litestream /usr/local/bin/litestream /usr/local/bin/litestream
COPY server/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/ ./
COPY --from=web /app/web/dist /app/web/dist
RUN mkdir -p /data && chown -R node:node /data && chmod +x docker-entrypoint.sh
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["./docker-entrypoint.sh"]
