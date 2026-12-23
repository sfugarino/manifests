# Vault

HashiCorp Vault from the official Helm chart (`hashicorp/vault` 0.32.0, Vault 1.21.2), namespace `vault`.

> **The running Vault is in dev mode.** It was installed with `server.dev.enabled: true`, so the pod runs
> `vault server -dev`: storage is **in memory**, it starts already unsealed with one key share, and the
> root token is fixed. Everything stored in it is **lost whenever the pod restarts** (it has restarted
> 6 times). Do not keep anything in it that you can't recreate. There is no PVC.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Intended standalone setup: 1Gi `local-path` data and audit volumes, pinned to `turing-two`, UI on LoadBalancer `10.0.0.241`. **It does not match what is running.** |
| `default-values.yaml` | The chart's default values, for reference |
| `unseal-keys.txt` | **Git-ignored.** Output of an earlier `vault operator init` (5 shares, threshold 3). It does not belong to the running dev instance. |
| `base64` | **Git-ignored.** Local scratch file |

Never commit `unseal-keys.txt` or `base64`; both are listed in `.gitignore`.

## What is deployed

Helm release `vault`, revision 1, installed 2026-05-23. The values it was installed with
(`helm get values vault -n vault`):

```yaml
global: {enabled: true, namespace: vault}
server:
  dev: {enabled: true}
  dataStorage: {enabled: true, size: 50Gi, storageClass: longhorn}   # no PVC exists, because dev mode ignores it
  nodeSelector: {kubernetes.io/hostname: turing-two}
  standalone: {enabled: true}
ui: {enabled: true, serviceType: LoadBalancer}
```

The repo's `values.yaml` differs: no `dev`, `local-path` 1Gi storage, and the pinned UI address.

## Access

| What | Address |
|---|---|
| UI and API | `http://10.0.0.241:8200` |
| In cluster | `http://vault.vault.svc:8200` |

The UI Service is pinned to `10.0.0.241` by the `metallb.io/loadBalancerIPs` annotation in `values.yaml`
(see `../metallb/README.md`). TLS is off.

```bash
kubectl -n vault exec vault-0 -- vault status
```

## Moving to a real (persistent) install

1. Edit `values.yaml` so it matches what you want, and make sure `server.dev` is not enabled.
2. Replace the release:
   ```bash
   helm upgrade --install vault hashicorp/vault -n vault -f values.yaml
   ```
   This restarts Vault and **discards everything in the dev instance**.
3. Initialise it once and keep the output somewhere safe (it is only shown once):
   ```bash
   kubectl -n vault exec vault-0 -- vault operator init -key-shares=5 -key-threshold=3
   ```
4. Unseal with 3 of the 5 keys after every restart:
   ```bash
   kubectl -n vault exec vault-0 -- vault operator unseal
   ```

Storage choice: the `local-path` volume in `values.yaml` lives on `turing-two` only, so Vault can't move
nodes. A Longhorn volume can follow the pod, at the price of the node-down handling described in the
cluster's other stateful apps.

## Not checked

- Whether anything depends on data stored in the current dev instance.
- Whether `unseal-keys.txt` still matches any live Vault.
