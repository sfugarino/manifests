#!/usr/bin/env bash
# Creates the image pull secret "docker-registry-pull" in a namespace, so its pods can pull from the registry.
# Usage: ./pull-secret.sh <namespace>
# Then reference it: imagePullSecrets: [{name: docker-registry-pull}] (Jupyter: singleuser.image.pullSecrets).
set -euo pipefail
NS="${1:?usage: $0 <namespace>}"
SRC=docker-registry
U="$(kubectl -n $SRC get secret docker-registry-credentials -o jsonpath='{.data.username}' | base64 -d)"
P="$(kubectl -n $SRC get secret docker-registry-credentials -o jsonpath='{.data.password}' | base64 -d)"
kubectl create namespace "$NS" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
kubectl -n "$NS" create secret docker-registry docker-registry-pull \
  --docker-server=localhost:30500 --docker-username="$U" --docker-password="$P" \
  --dry-run=client -o yaml | kubectl apply -f -
