#!/usr/bin/env bash
# Smoke test: health, model list and one chat completion against the engine, via a port-forward.
set -euo pipefail
NS=tensorfold
PORT="${PORT:-18080}"

command -v curl >/dev/null || { echo "curl not found" >&2; exit 1; }
KEY="$(kubectl -n "$NS" get secret tensorfold-engine -o jsonpath='{.data.api-key}' | base64 -d)"
AUTH=(-H "Authorization: Bearer $KEY")

kubectl -n "$NS" port-forward svc/tensorfold-engine "$PORT:8080" >/dev/null 2>&1 &
PF=$!
trap 'kill $PF 2>/dev/null || true' EXIT
for _ in $(seq 20); do curl -fs "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break; sleep 0.5; done

BASE="http://127.0.0.1:$PORT"
echo "== /health";    curl -fsS "$BASE/health"; echo
echo "== /v1/models"; MODELS="$(curl -fsS "${AUTH[@]}" "$BASE/v1/models")"; echo "$MODELS"
MODEL="$(printf '%s' "$MODELS" | sed -n 's/.*"id" *: *"\([^"]*\)".*/\1/p' | head -1)"
[[ -n "$MODEL" ]] || { echo "no model id found" >&2; exit 1; }

echo "== chat completion ($MODEL)"
START=$(date +%s.%N)
curl -fsS "${AUTH[@]}" "$BASE/v1/chat/completions" -H 'Content-Type: application/json' -d "{
  \"model\": \"$MODEL\",
  \"messages\": [{\"role\": \"user\", \"content\": \"Write three sentences about Kubernetes.\"}],
  \"max_tokens\": 200
}"
echo
echo "== took $(awk -v s="$START" -v e="$(date +%s.%N)" 'BEGIN { printf "%.1f", e - s }') s"
