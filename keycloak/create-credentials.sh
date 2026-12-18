#!/usr/bin/env bash
# Creates the keycloak-credentials Secret that keycloak.yaml reads its passwords from.
# The passwords are random and never stored in this repo. Run once, before
# `kubectl apply -f keycloak.yaml`; it does nothing if the Secret already exists.
#
# Read a password back with:
#   kubectl -n keycloak get secret keycloak-credentials -o jsonpath='{.data.admin-password}' | base64 -d
#
# Note: Postgres and Keycloak only use these on first start. To rotate them on a
# running install, change the database role's password (ALTER ROLE) and the admin
# user's password (kcadm.sh set-password) as well as this Secret.
set -euo pipefail
NS=keycloak
if kubectl -n "$NS" get secret keycloak-credentials >/dev/null 2>&1; then
  echo "keycloak-credentials already exists in $NS; leaving it unchanged"
  exit 0
fi
kubectl get namespace "$NS" >/dev/null 2>&1 || kubectl create namespace "$NS"
kubectl -n "$NS" create secret generic keycloak-credentials \
  --from-literal=admin-password="$(openssl rand -base64 24 | tr -d '/+=')" \
  --from-literal=db-password="$(openssl rand -hex 24)"
echo "created keycloak-credentials in $NS"
