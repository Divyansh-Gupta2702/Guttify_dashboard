#!/bin/sh
set -eu

if [ "${AUTO_DB_SEED:-true}" = "true" ]; then
  echo "[entrypoint] Ensuring initial seed data..."
  node dist/seed.cjs
fi

exec "$@"
