#!/usr/bin/env bash
# Creates the `minio` Secret that values.yaml points at (existingSecret: minio).
# The root password is random and never stored in this repo. Run once, before
# install.sh; it does nothing if the Secret already exists.
#
# Read the root login back with:
#   kubectl -n minio get secret minio -o jsonpath='{.data.rootUser}' | base64 -d; echo
#   kubectl -n minio get secret minio -o jsonpath='{.data.rootPassword}' | base64 -d; echo
#
# To rotate on a running install: replace rootPassword in this Secret, then
# scale the deployment to 0 and back to 1 (MinIO reads the root login at startup;
# scaling avoids two MinIO processes sharing the volume during a rolling restart).
set -euo pipefail
NS=minio
ROOT_USER=${MINIO_ROOT_USER:-admin}
if kubectl -n "$NS" get secret minio >/dev/null 2>&1; then
  echo "secret minio already exists in $NS; leaving it unchanged"
  exit 0
fi
kubectl get namespace "$NS" >/dev/null 2>&1 || kubectl create namespace "$NS"
kubectl -n "$NS" create secret generic minio \
  --from-literal=rootUser="$ROOT_USER" \
  --from-literal=rootPassword="$(openssl rand -base64 30 | tr -d '/+=')"
kubectl -n "$NS" label secret minio app=minio
echo "created secret minio in $NS (root user: $ROOT_USER)"
