#!/bin/sh
set -e
case "$1" in
  api)
    echo "hotfix: applying database migrations…"
    (cd /app/packages/db && PRISMA_HIDE_UPDATE_MESSAGE=1 bun --bun x prisma migrate deploy)
    exec bun /app/apps/api/src/index.ts
    ;;
  worker)
    exec bun /app/apps/api/src/worker.ts
    ;;
  seed)
    (cd /app/packages/db && bun prisma/seed.ts)
    ;;
  *)
    exec "$@"
    ;;
esac
