#!/usr/bin/env bash
# Creates the redis-credentials Secret (key: password) that redis.yaml reads. Random, never stored in the repo.
# Read it back: kubectl -n redis get secret redis-credentials -o jsonpath='{.data.password}' | base64 -d
set -euo pipefail
NS=redis
kubectl get namespace "$NS" >/dev/null 2>&1 || kubectl create namespace "$NS"
if kubectl -n "$NS" get secret redis-credentials >/dev/null 2>&1; then
  echo "redis-credentials already exists; leaving it unchanged"; exit 0
fi
kubectl -n "$NS" create secret generic redis-credentials \
  --from-literal=password="$(openssl rand -hex 24)"
echo "created redis-credentials in $NS"
