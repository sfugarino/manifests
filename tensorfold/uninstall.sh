#!/usr/bin/env bash
# Removes TensorFold. Keeps the volumes (binaries, downloaded models, UI history) unless --purge is given.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NS=tensorfold

kubectl delete -f "$DIR/web.yaml" --ignore-not-found
kubectl delete -f "$DIR/engine.yaml" --ignore-not-found
kubectl delete -f "$DIR/../dashboard/grafana/tensorfold-proxy.yaml" --ignore-not-found
kubectl delete -f "$DIR/scripts-configmap.yaml" --ignore-not-found
kubectl -n "$NS" delete configmap tensorfold-config --ignore-not-found

if [[ "${1:-}" == "--purge" ]]; then
  echo "Purging volumes, secrets and the namespace (downloaded models are deleted)"
  kubectl delete -f "$DIR/pvc.yaml" --ignore-not-found
  kubectl delete -f "$DIR/namespace.yaml" --ignore-not-found
else
  echo "Kept PVCs tensorfold-data / tensorfold-web-data and the secrets. Run with --purge to delete everything."
fi
