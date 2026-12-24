#!/usr/bin/env bash
# Build the arm64 image on this machine and push it to the in-cluster registry through a temporary port-forward.
# Usage: ./build.sh [tag]      (default tag: today's date and the git short sha)
# The registry login is read from its Secret and passed over stdin; it is never printed.
set -euo pipefail
cd "$(dirname "$0")"
TAG="${1:-$(date +%Y%m%d)-$(git rev-parse --short HEAD 2>/dev/null || echo dev)}"
PORT=5055
IMAGE="localhost:${PORT}/cluster-admin:${TAG}"

docker buildx build --platform linux/arm64 --load -t "$IMAGE" .

kubectl -n docker-registry port-forward svc/docker-registry "${PORT}:5000" >/dev/null 2>&1 &
PF=$!
# Log in with a throwaway Docker config so the workstation's credential helper (and its GPG prompt) is not involved.
DCFG="$(mktemp -d)"; echo '{}' > "$DCFG/config.json"
trap 'kill $PF 2>/dev/null || true; rm -rf "$DCFG"' EXIT
for _ in $(seq 1 20); do (echo >"/dev/tcp/127.0.0.1/${PORT}") 2>/dev/null && break; sleep 0.5; done

kubectl -n docker-registry get secret docker-registry-credentials -o jsonpath='{.data.password}' | base64 -d \
  | DOCKER_CONFIG="$DCFG" docker login "localhost:${PORT}" -u admin --password-stdin >/dev/null
DOCKER_CONFIG="$DCFG" docker push "$IMAGE"
echo
echo "Pushed. Nodes pull it as:  localhost:30500/cluster-admin:${TAG}"
echo "Deploy with:  kubectl -n cluster-admin set image deploy/cluster-admin cluster-admin=localhost:30500/cluster-admin:${TAG}"
