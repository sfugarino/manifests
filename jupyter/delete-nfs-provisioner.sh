#!/usr/bin/env bash
set -euo pipefail

helm delete juphub-nfs-subdir-external-provisioner --namespace=nfs-system
