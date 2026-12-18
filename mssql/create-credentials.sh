#!/usr/bin/env bash
# Creates the mssql-secret Secret that deployment.yaml reads the sa password from.
# The password is random and never stored in this repo. Run once, before
# `kubectl apply -f deployment.yaml`; it does nothing if the Secret already exists.
#
# Read it back with:
#   kubectl -n mssql get secret mssql-secret -o jsonpath='{.data.MSSQL_SA_PASSWORD}' | base64 -d; echo
#
# SQL Server only uses MSSQL_SA_PASSWORD when it first creates master. To rotate
# it on a running server, run ALTER LOGIN sa WITH PASSWORD = '...' as well as
# updating this Secret.
set -euo pipefail
NS=mssql
if kubectl -n "$NS" get secret mssql-secret >/dev/null 2>&1; then
  echo "mssql-secret already exists in $NS; leaving it unchanged"
  exit 0
fi
kubectl get namespace "$NS" >/dev/null 2>&1 || kubectl create namespace "$NS"
# SQL Server's policy needs upper, lower, digit and symbol characters
kubectl -n "$NS" create secret generic mssql-secret \
  --from-literal=MSSQL_SA_PASSWORD="Sa-$(openssl rand -hex 16)-$(openssl rand -base64 12 | tr -dc 'A-Z' | head -c 4)x9"
echo "created mssql-secret in $NS"
