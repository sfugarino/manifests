#!/usr/bin/env bash
# Creates the admin password Secret (random, only if missing) and installs OpenSearch. See README.md.
set -euo pipefail
kubectl get namespace opensearch >/dev/null 2>&1 || kubectl create namespace opensearch
kubectl -n opensearch get secret opensearch-admin >/dev/null 2>&1 || \
  kubectl -n opensearch create secret generic opensearch-admin --from-literal=password="Os1!$(openssl rand -hex 14)"
helm upgrade --install opensearch opensearch/opensearch --version 3.11.0 -f "$(dirname "$0")/values.yaml" -n opensearch
