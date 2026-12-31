# my-func2-app

Azure Functions app (`HttpExample` HTTP trigger) running on the cluster. It was originally deployed with `func kubernetes deploy`. `my-func2-app.yaml` is an export of the live objects, so this folder is now the source of truth.

| Object | Name | Notes |
|---|---|---|
| ServiceAccount | `my-func2-app-function-keys-identity-svc-act` | Identity the Functions host uses to manage its keys |
| Role | `functions-keys-manager-role` | **Shared** with `my-functions-app`. Edit with care |
| RoleBinding | `my-func2-app-…-functions-keys-manager-rolebinding` | Binds the role to the ServiceAccount |
| Deployment | `my-func2-app-http` | 1 replica, image `sfugarino/my-func2-app:latest`, `imagePullPolicy: Always` |
| Service | `my-func2-app-http` | `LoadBalancer` on port 80. MetalLB currently assigns `10.0.0.245` |

## Scheduling

The image is **amd64-only**, so the Deployment uses `nodeSelector: kubernetes.io/arch: amd64`. `latte-panda` is the only x86 node, so the app can run nowhere else. If that node is down, the app is down.

(The selector previously used the deprecated `beta.kubernetes.io/arch` label.)

## Secrets (not in git)

The Deployment needs two Secrets in `default` that must already exist:

| Secret | Keys | Purpose |
|---|---|---|
| `my-func2-app` | `AzureWebJobsStorage`, `FUNCTIONS_WORKER_RUNTIME`, `FUNCTIONS_INPROC_NET8_ENABLED` | Loaded via `envFrom` |
| `func-keys-kube-secret-my-func2-app` | `host.master`, `host.function.default`, `host.systemKey.default`, `functions.httpexample.default` | Function keys, read and written by the host (`AzureWebJobsSecretStorageType=kubernetes`) |

To recreate them on a new cluster, run `func kubernetes deploy --dry-run` from the function project to generate them, or create them by hand with `kubectl create secret generic`.

## Function key for callers, from Vault

`vault-secret.yaml` has the Vault Secrets Operator (see [`../vault/README.md`](../vault/README.md)) copy
`secret/my-func2-app` from Vault into the Secret `my-func2-app-caller-key`, key `functions.httpexample.default`, every
minute. Things that call the function read it there:

```bash
kubectl apply -f vault-secret.yaml
KEY=$(kubectl get secret -n default my-func2-app-caller-key -o jsonpath='{.data.functions\.httpexample\.default}' | base64 -d)
curl -H "x-functions-key: $KEY" "http://10.0.0.245/api/HttpExample?name=Sam"
```

**The app does not read this.** It still checks keys against `func-keys-kube-secret-my-func2-app`. Changing the value in
Vault changes only the synced copy, which then stops working. If the app's key is regenerated, put the new one in Vault.

To change the key in both places, run `./rotate-key.sh`. It generates a new key, restarts the app (which pulls the image
again), checks that the new key works and the old one doesn't, and restores the old key if something fails.

## Deploy

```bash
kubectl apply -f my-func2-app.yaml
kubectl rollout status deploy/my-func2-app-http
```

`imagePullPolicy: Always` with the `:latest` tag means every rollout pulls from Docker Hub, so `latte-panda` needs working DNS for the pull to succeed. If the pull fails, the old pod keeps serving (`maxUnavailable` rounds down to 0 with 1 replica) until the new one is Ready.

Redeploying with `func kubernetes deploy` will overwrite these objects. Its generated Deployment has **no** arch selector (the selector was added later, by hand), so the pod could land on an arm64 node and fail with `exec format error`. Re-apply this file afterwards, or stop using `func kubernetes deploy` for this app.
