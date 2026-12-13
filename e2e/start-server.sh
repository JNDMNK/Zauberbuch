#!/usr/bin/env bash
# Startet den gebauten Server mit einer frischen Datenbank in einem Wegwerf-Ordner (für Playwright)
set -euo pipefail
cd "$(dirname "$0")/../server"
DATA=$(mktemp -d)
export DATA_DIR="$DATA" DATABASE_URL="file:$DATA/zauberbuch.db" PORT="${E2E_PORT:-8090}" \
  JWT_SECRET=e2e-secret-0123456789-abcdefghijklmnop ADMIN_USERNAME=admin ADMIN_PASSWORD=admin12345 \
  AUTH_RATE_LIMIT_MAX=1000 CLIENT_DIST=../client/dist SEED_EXAMPLES=true
if [ -n "${MAIL_OUTBOX_DIR:-}" ]; then rm -rf "$MAIL_OUTBOX_DIR"; fi
npx prisma migrate deploy >/dev/null
exec node dist/index.js
