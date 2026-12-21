#!/usr/bin/env bash
set -euo pipefail

# Note: the namespace and user PVCs are kept so notebook data survives.
helm delete jupyterhub --namespace jupyter
