# MinIO on k3s

This folder contains Kubernetes and Helm manifests to deploy MinIO in standalone mode on a k3s cluster.

| | |
|---|---|
| Release | Helm `minio`, chart `minio/minio` 5.4.0, namespace `minio` |
| Image | `pgsty/minio:RELEASE.2026-08-04T00-00-00Z` (a community fork; the official `quay.io/minio` and `docker.io/minio` images are no longer publicly pullable) |
| Console | `http://10.0.0.249:9001` (LoadBalancer, pinned by annotation) |
| S3 API | `minio.minio.svc:9000`, in the cluster only (ClusterIP) |
| Data | `s3-pvc`, Longhorn, 100Gi, read-write-once |
| Used by | the Loki and MCP manifests (`../loki`, `../mcp/minio-mcp.yaml`) |

## Files in this directory

- `pvc.yaml`: PersistentVolumeClaim named `s3-pvc` in namespace `minio` (100Gi, Longhorn).
- `create-credentials.sh`: creates the `minio` Secret with the root login (random password, never stored in this repo).
- `values.yaml`: Helm values used for MinIO deployment.
- `install.sh`: Helm install/upgrade command.
- `uninstall.sh`: Runs `helm delete minio`. It keeps the PVC and the Secret.
- `default-values.yaml`: the chart's default values, for reference.
- `examples/MinioS3Demo`, `minio.sln`: a small .NET S3 client example.
- `minio.html`, `console.png`: an older install guide and a console screenshot.

## Sign-in through Keycloak (2026-12-23)

The console (`http://10.0.0.249:9001`) offers a "Keycloak" button (realm `homelab`, client `minio`), configured by the `oidc` block in
`values.yaml`. The client id and secret are in the Secret `minio-oidc` (created by hand, not in git). MinIO takes the user's permissions
from the `policy` claim, which Keycloak fills with the user's **group names**: the group `consoleAdmin` (member: `sam`) gives the MinIO
policy `consoleAdmin`, and a Keycloak user in no such group is refused. The root login still works as a way back in.

## Prerequisites

- A running k3s cluster.
- `kubectl` configured to access your k3s cluster.
- `helm` installed.
- A storage class named `longhorn` available in the cluster (used by `pvc.yaml`).
- At least one node labelled `homelab/stateful=true`. The pod runs only on those nodes, and the Longhorn
  volume follows it. It is on `turing-three` today.

## 1) Add MinIO Helm repo

Run once on your workstation:

```bash
helm repo add minio https://charts.min.io/
helm repo update
```

## 2) Create namespace (optional but recommended)

```bash
kubectl create namespace minio --dry-run=client -o yaml | kubectl apply -f -
```

## 3) Create Secret and PVC

Apply the required objects before Helm install:

```bash
./create-credentials.sh
kubectl apply -f pvc.yaml
```

## 4) Install or upgrade MinIO

Make script executable and run it:

```bash
chmod +x install.sh
./install.sh
```

The script runs:

```bash
helm upgrade --install minio minio/minio --namespace minio --create-namespace -f values.yaml
```

### Upgrading the running release

Two quirks mean a plain `install.sh` can fail or quietly break metrics:

- The ServiceMonitor `minio/minio` has the label `release: prometeus-stack`, set by hand so that Prometheus
  scrapes it. Helm 4's default server-side apply fails on that field conflict, so upgrade with
  `--server-side=false`. Don't use `--force-conflicts`: it resets the label to `minio` and silently stops metrics.
- The volume is read-write-once and MinIO is standalone, so scale the deployment to 0 first if the pod template
  changes (`deploymentUpdate` is already `Recreate`).

```bash
helm upgrade minio minio/minio --version 5.4.0 -n minio -f values.yaml --server-side=false
```

If `--wait` fails because a Service is stuck terminating, re-run without it; Helm recreates what is missing.

## 5) Verify deployment

Check pod, service, and PVC status:

```bash
kubectl -n minio get pods
kubectl -n minio get svc
kubectl -n minio get pvc s3-pvc
```

Wait until MinIO pod is `Running` and service is created.

## Access MinIO Console

Your current config sets:

- `consoleService.type: LoadBalancer`
- `consoleService.port: 9001`

Get external endpoint:

```bash
kubectl -n minio get svc minio-console
```

If your k3s environment does not provide external LoadBalancers, use port-forward:

```bash
kubectl -n minio port-forward svc/minio-console 9001:9001
```

Then open:

- http://localhost:9001

## Credentials

The root login lives in the `minio` Secret, created by `create-credentials.sh`.
Read it with:

```bash
kubectl -n minio get secret minio -o jsonpath='{.data.rootUser}' | base64 -d; echo
kubectl -n minio get secret minio -o jsonpath='{.data.rootPassword}' | base64 -d; echo
```

`values.yaml` sets `users: []`, so the chart does not create its default
`console` user (published password, `consoleAdmin` rights). Log in to the
console with the root login.

To rotate the root password: replace `rootPassword` in the Secret, then scale
the deployment to 0 and back to 1. MinIO reads the root login at startup, and
scaling (instead of a rolling restart) avoids two MinIO processes sharing the
volume.

## Uninstall

If `uninstall.sh` already contains your uninstall commands:

```bash
chmod +x uninstall.sh
./uninstall.sh
```

Or manually:

```bash
helm -n minio uninstall minio
kubectl -n minio delete secret minio
kubectl delete -f pvc.yaml          # deletes all stored data
kubectl delete namespace minio
```

## Notes about current values

From `values.yaml`:

- Mode is `standalone`.
- Persistence uses existing claim `s3-pvc`.
- The pod runs on any `homelab/stateful=true` node, with a preferred anti-affinity away from other stateful apps.
- Strategy is `Recreate`, and the memory request is 4Gi.
- Metrics `serviceMonitor` is enabled (requires Prometheus Operator CRDs in cluster).
- `users: []` so the chart doesn't create its default `console` user.

## Backups

None. Longhorn has no backup target configured (see `../longhorn/README.md`), so losing `s3-pvc` loses every bucket.

## Checked (2026-12-23)

- The release is `deployed` at revision 8 and the pod is running on `turing-three`.
- The console at `http://10.0.0.249:9001` returns 200, and the S3 health check `/minio/health/live` returns 200.
- Not checked: bucket contents, or a login.
