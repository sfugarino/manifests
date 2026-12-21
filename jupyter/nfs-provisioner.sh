#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

helm repo add nfs-subdir-external-provisioner https://kubernetes-sigs.github.io/nfs-subdir-external-provisioner/ --force-update
helm repo update nfs-subdir-external-provisioner

helm upgrade --install juphub-nfs-subdir-external-provisioner nfs-subdir-external-provisioner/nfs-subdir-external-provisioner \
  --values=nfs-values.yaml \
  --namespace=nfs-system \
  --create-namespace
