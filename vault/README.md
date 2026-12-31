# Vault

HashiCorp Vault from the official Helm chart (`hashicorp/vault` 0.32.0, Vault 1.21.2), namespace `vault`.
Standalone, **persistent**: file storage on a Longhorn volume. It is not in dev mode.

## Install

```bash
helm repo add hashicorp https://helm.releases.hashicorp.com
helm install vault hashicorp/vault --version 0.32.0 -n vault --create-namespace -f values.yaml
```

Then initialise it once. The output is shown only once, so keep it safe:

```bash
umask 077
kubectl -n vault exec vault-0 -- vault operator init -key-shares=5 -key-threshold=3 -format=json > unseal-keys.json
```

`unseal-keys.json` holds the 5 unseal keys and the root token. It is git-ignored; back it up somewhere
off the cluster. If you lose 3 of the 5 keys, the data cannot be recovered.

## Unseal after every restart

Vault starts sealed whenever the pod restarts and does not unseal itself. Use any 3 of the 5 keys:

```bash
kubectl -n vault exec -it vault-0 -- vault operator unseal      # run three times, one key each
kubectl -n vault exec vault-0 -- vault status
```

Nothing automates this yet. While Vault is sealed, anything that reads from it fails. Today that is the Vault Secrets
Operator: the Secrets it has synced stay, but they aren't refreshed.

## Vault Secrets Operator (2026-12-30)

Copies Vault values into Kubernetes Secrets. Chart `hashicorp/vault-secrets-operator` 1.6.2, namespace
`vault-secrets-operator`:

```bash
helm show crds hashicorp/vault-secrets-operator --version 1.6.2 | kubectl apply --server-side --force-conflicts -f -
helm upgrade --install vault-secrets-operator hashicorp/vault-secrets-operator --version 1.6.2 \
  -n vault-secrets-operator --create-namespace -f vso-values.yaml
```

The first command matters: CRDs from an earlier attempt (May 2026) were in the cluster, and Helm doesn't update CRDs.
The operator can read and write Secrets in **every** namespace.

It logs in with Vault's `kubernetes` auth method, which lives inside Vault, not in git (written with the root token):

```bash
vault auth enable kubernetes
vault write auth/kubernetes/config kubernetes_host=https://kubernetes.default.svc
echo 'path "secret/data/my-func2-app" { capabilities = ["read"] }' | vault policy write my-func2-app-key -
vault write auth/kubernetes/role/my-func2-app-key bound_service_account_names=my-func2-app-key-reader \
  bound_service_account_namespaces=default audience=vault policies=my-func2-app-key ttl=1h
```

The only user so far is [`../my-func2-app/vault-secret.yaml`](../my-func2-app/vault-secret.yaml).

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Standalone, file storage, Longhorn volumes, UI on LoadBalancer `10.0.0.241` |
| `default-values.yaml` | The chart's default values, for reference |
| `vso-values.yaml` | Helm values for the Vault Secrets Operator |
| `unseal-keys.json` | **Git-ignored.** The unseal keys and root token for the current install |
| `unseal-keys.old.txt` | **Git-ignored.** Keys from an earlier init (5 shares, threshold 3). They don't match this install; delete the file once you're sure you don't need it |
| `base64` | **Git-ignored.** Local scratch file |

`.gitignore` covers `unseal-keys*` and `base64`. Never commit them.

## Sign-in through Keycloak (2026-12-23)

The UI (`http://10.0.0.241:8200`) accepts **Method: OIDC** (role `default`, leave it blank) against Keycloak realm `homelab`, client `vault`. The
settings live inside Vault, not in Helm: the `oidc` auth method, the policy `sso-admin` (full access, the same reach as the root token) and the role
`default`, which only admits the Keycloak user whose email is `admin@localhost` (`sam`) and gives a token for 8 hours. They were written with the root
token, whose client secret was passed over stdin. The root token and unseal keys keep working, and they are the way back in if Keycloak is down.
Command line: `vault login -method=oidc role=default` (the redirect `http://localhost:8250/oidc/callback` is allowed).

## What is deployed

| Item | Value |
|---|---|
| Storage | `file` backend at `/vault/data` on PVC `data-vault-0` (Longhorn, 5Gi) |
| Audit volume | PVC `audit-vault-0` (Longhorn, 2Gi). No audit device is enabled yet: `vault audit enable file file_path=/vault/audit/audit.log` |
| Scheduling | Nodes labelled `homelab/stateful=true`; a Longhorn volume can follow the pod |
| TLS | Off |
| Injector | Enabled (`vault-agent-injector`); nothing uses it yet |

## Access

| What | Address |
|---|---|
| UI and API | `http://10.0.0.241:8200` |
| In cluster | `http://vault.vault.svc:8200` |

The UI Service is pinned to `10.0.0.241` by the `metallb.io/loadBalancerIPs` annotation (see `../metallb/README.md`).
Log in to the UI with the root token from `unseal-keys.json`, and create narrower tokens or policies for real
use rather than keeping the root token around.

## Tested (2026-12-23)

- Fresh install, `vault status` shows storage type `file`, 5 shares, threshold 3.
- Wrote a key-value secret, deleted the pod, unsealed with 3 keys, and read the secret back.
- The UI address `10.0.0.241:8200` reports initialised and unsealed, and the UI page returns 200.
- Not tested: a node failure with the volume moving to another node, restoring from a Longhorn backup.

## History

Until 2026-12-23 the release ran in dev mode (`vault server -dev`: in-memory, no PVC, fixed root token),
so its data was lost on every restart. Nothing in the cluster or repo used it. It was replaced by an
uninstall and a fresh install, because a StatefulSet can't gain volume claims in an upgrade.
