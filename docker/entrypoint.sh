#!/bin/sh
set -eu

if [ ! -f /tmp/finpulse.duckdb ] && [ -f /app/seed/finpulse.duckdb ]; then
  cp /app/seed/finpulse.duckdb /tmp/finpulse.duckdb
fi

export FINPULSE_DB_PATH="/tmp/finpulse.duckdb"
export FINPULSE_CORS_ORIGIN_REGEX="${FINPULSE_CORS_ORIGIN_REGEX:-^https://.*\\.vercel\\.app$}"
export PYTHONPATH="/app:/app/backend"

API_PID=""
cleanup() {
  if [ -n "$API_PID" ] && kill -0 "$API_PID" 2>/dev/null; then
    kill "$API_PID" 2>/dev/null || true
    wait "$API_PID" 2>/dev/null || true
  fi
}
trap cleanup INT TERM EXIT

uvicorn app.main:app --app-dir /app/backend --host 127.0.0.1 --port 8000 --log-level warning &
API_PID=$!

READY=0
for i in $(seq 1 60); do
  if ! kill -0 "$API_PID" 2>/dev/null; then
    echo "FastAPI process exited unexpectedly during boot." >&2
    exit 1
  fi
  if python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=1)" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 0.25
done

if [ "$READY" -ne 1 ]; then
  echo "FastAPI health check did not pass within timeout." >&2
  exit 1
fi

export HOSTNAME="0.0.0.0"
export PORT="${PORT:-80}"
node /app/frontend/server.js
