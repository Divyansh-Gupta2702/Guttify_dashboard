#!/bin/sh
set -eu

node --no-warnings prisma/docker-init.mjs

if [ "${AUTO_DB_SEED:-true}" = "true" ]; then
  echo "[entrypoint] Ensuring initial seed data..."
  node prisma/seed.cjs
fi

exec "$@"
