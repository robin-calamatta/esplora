#!/bin/sh
set -e
DB_PATH="${DB_PATH:-/data/esplora.db}"; export DB_PATH
export LITESTREAM_REGION="${LITESTREAM_REGION:-auto}"

if ! touch "$(dirname "$DB_PATH")/.write-test" 2>/dev/null; then
  echo "ERROR: $(dirname "$DB_PATH") is not writable. Mount a persistent volume there." >&2; exit 1
fi
rm -f "$(dirname "$DB_PATH")/.write-test"

if [ -n "$LITESTREAM_BUCKET" ]; then
  if [ ! -f "$DB_PATH" ]; then
    echo "[backup] No database on disk; restoring latest backup if one exists…"
    litestream restore -if-replica-exists -config /app/server/litestream.yml "$DB_PATH"
  fi
  echo "[backup] Continuous backup to bucket '$LITESTREAM_BUCKET' is ON"
  exec litestream replicate -config /app/server/litestream.yml -exec "node src/index.js"
else
  echo "[backup] LITESTREAM_BUCKET not set: running WITHOUT off-server backups"
  exec node src/index.js
fi
