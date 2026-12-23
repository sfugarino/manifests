#!/usr/bin/env bash
# Builds the Angular app and publishes it: the built files go into the ConfigMap tensorfold-switcher-ui-dist,
# which nginx (switcher-ui.yaml) serves. Needs node/npm and kubectl. Re-run after every change to the app.
set -euo pipefail
cd "$(dirname "$0")"
[ -d node_modules ] || npm ci
npm run build
kubectl -n tensorfold create configmap tensorfold-switcher-ui-dist --from-file=dist/switcher-ui/browser \
  --dry-run=client -o yaml | kubectl apply --server-side --force-conflicts -f -
kubectl apply -f ../switcher-ui.yaml
kubectl -n tensorfold rollout restart deploy/tensorfold-switcher-ui
kubectl -n tensorfold rollout status deploy/tensorfold-switcher-ui --timeout=120s
echo "Switcher UI: http://$(kubectl -n tensorfold get svc tensorfold-switcher-ui -o jsonpath='{.status.loadBalancer.ingress[0].ip}')/"
