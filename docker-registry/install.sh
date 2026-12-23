#!/usr/bin/env bash
# Installs the registry. Creates the credentials on the first run (kept in the cluster, never in git) and leaves them
# alone afterwards, so re-running is safe. Needs kubectl and htpasswd (apache2-utils).
set -euo pipefail
cd "$(dirname "$0")"
NS=docker-registry
USER_NAME="${REGISTRY_USER:-admin}"

kubectl apply -f namespace.yaml

if ! kubectl -n "$NS" get secret docker-registry-auth >/dev/null 2>&1; then
  PASS="${REGISTRY_PASSWORD:-$(openssl rand -base64 18 | tr -d '/+=' | head -c 24)}"
  HT="$(mktemp)"; trap 'rm -f "$HT"' EXIT
  htpasswd -B -b -c "$HT" "$USER_NAME" "$PASS" 2>/dev/null
  kubectl -n "$NS" create secret generic docker-registry-auth --from-file=htpasswd="$HT"
  kubectl -n "$NS" create secret generic docker-registry-credentials \
    --from-literal=username="$USER_NAME" --from-literal=password="$PASS"
  echo "Created the registry login (user $USER_NAME). Read it with:"
  echo "  kubectl -n $NS get secret docker-registry-credentials -o jsonpath='{.data.password}' | base64 -d"
fi

kubectl apply -f pvc.yaml -f deployment.yaml -f service.yaml
kubectl -n "$NS" rollout status deploy/docker-registry --timeout=180s
echo "Registry is up on every node at localhost:30500 (and docker-registry.$NS.svc:5000 in the cluster)."
