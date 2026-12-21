#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

CHART_VERSION="${CHART_VERSION:-4.3.2}"

if [[ ! -f secrets.yaml ]]; then
  echo "secrets.yaml not found; copy secrets.example.yaml and fill it in" >&2
  exit 1
fi

helm repo add jupyterhub https://hub.jupyter.org/helm-chart/ --force-update
helm repo update jupyterhub

helm upgrade --cleanup-on-fail \
  --install jupyterhub jupyterhub/jupyterhub \
  --version "$CHART_VERSION" \
  --namespace jupyter \
  --create-namespace \
  --values values.yaml \
  --values secrets.yaml
