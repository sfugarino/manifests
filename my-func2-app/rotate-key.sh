#!/usr/bin/env bash
# Replaces the HttpExample function key in both places that hold it: the app's own Secret and Vault (which the Vault
# Secrets Operator copies to my-func2-app-caller-key). Restarts the app, checks the new key, and puts the old one back
# if anything fails. Never prints a key. Callers using the old key get 401 afterwards.
#
# Vault token: $VAULT_TOKEN if set, otherwise the root token in ../vault/unseal-keys.json.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

NS=default
APP=my-func2-app-http
APP_SECRET=func-keys-kube-secret-my-func2-app
SYNCED_SECRET=my-func2-app-caller-key
FIELD=functions.httpexample.default
VAULT_PATH=secret/my-func2-app
URL=http://10.0.0.245/api/HttpExample

TOKEN="${VAULT_TOKEN:-$(jq -r .root_token ../vault/unseal-keys.json)}"

# Runs a vault command in the Vault pod. The token, and any value, go over stdin.
in_vault() { { printf '%s\n' "$TOKEN"; cat; } | kubectl exec -i -n vault vault-0 -- sh -c 'read -r VAULT_TOKEN; export VAULT_TOKEN; vault "$@"' sh "$@"; }
read_secret() { kubectl get secret -n "$NS" "$1" -o "jsonpath={.data.${FIELD//./\\.}}" | base64 -d; }
set_app_key() {
  printf '{"stringData":{"%s":"%s"}}' "$FIELD" "$1" |
    kubectl patch secret -n "$NS" "$APP_SECRET" --type merge --patch-file /dev/stdin >/dev/null
}
set_vault_key() { printf '%s' "$1" | in_vault kv patch "$VAULT_PATH" "$FIELD=-" >/dev/null; }
restart_app() {
  kubectl rollout restart -n "$NS" "deploy/$APP" >/dev/null
  kubectl rollout status -n "$NS" "deploy/$APP" --timeout=5m
}
status_with() {   # HTTP status of a call made with key $1
  printf 'x-functions-key: %s\n' "$1" | curl -s -m 30 -o /dev/null -w '%{http_code}' -H @- "$URL?name=rotation-check" || true
}
wait_for_status() {   # key, wanted status
  for _ in $(seq 30); do [[ "$(status_with "$1")" == "$2" ]] && return 0; sleep 4; done
  return 1
}

# --- preflight: change nothing unless everything is reachable -------------------
in_vault kv get "$VAULT_PATH" </dev/null >/dev/null || { echo "cannot read $VAULT_PATH (Vault sealed, or bad token?)" >&2; exit 1; }
OLD="$(read_secret "$APP_SECRET")"
[[ -n "$OLD" ]] || { echo "no current key in $APP_SECRET" >&2; exit 1; }
[[ "$(status_with "$OLD")" == 200 ]] || { echo "the current key doesn't work, so a failure couldn't be told apart; stopping" >&2; exit 1; }
NEW="$(openssl rand -hex 32)"

restore() {
  trap - ERR INT TERM
  echo "FAILED: putting the old key back" >&2
  set_app_key "$OLD"
  set_vault_key "$OLD" || echo "could not restore the Vault copy" >&2
  restart_app
  exit 1
}
trap restore ERR INT TERM

echo "setting the new key in $APP_SECRET"; set_app_key "$NEW"
echo "setting the new key in Vault";       set_vault_key "$NEW"
echo "restarting $APP";                    restart_app

echo "checking"
wait_for_status "$NEW" 200 || { echo "new key not accepted" >&2; restore; }
wait_for_status "$OLD" 401 || { echo "old key still accepted" >&2; restore; }
trap - ERR INT TERM
echo "new key accepted, old key rejected"

for _ in $(seq 36); do
  if [[ "$(read_secret "$SYNCED_SECRET")" == "$NEW" ]]; then echo "$SYNCED_SECRET is up to date"; exit 0; fi
  sleep 5
done
echo "WARNING: $SYNCED_SECRET has not picked up the new key yet; check: kubectl get vaultstaticsecret -n $NS" >&2
exit 1
