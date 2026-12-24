# Argo CD

Argo CD v3.4.1, namespace `argocd`. **This directory holds no manifests.** Argo CD is already running in the
cluster, but nothing in this repo installed it or configures it, so this README only records what is deployed.

## What is deployed

| Component | Image |
|---|---|
| `argocd-server` (UI and API) | `quay.io/argoproj/argocd:v3.4.1` |
| `argocd-repo-server`, `argocd-application-controller` (StatefulSet), `argocd-applicationset-controller`, `argocd-notifications-controller` | `quay.io/argoproj/argocd:v3.4.1` |
| `argocd-dex-server` | `ghcr.io/dexidp/dex:v2.45.0` |
| `argocd-redis` | `redis:8.2.3-alpine` |

Each runs one replica. There is no Helm release (`helm list -n argocd` is empty); the labels
(`app.kubernetes.io/part-of: argocd`) look like the project's stock install manifest. I haven't confirmed which
command installed it.

**Applications:** none. There are no `Application` or `ApplicationSet` objects and only the `default` project, so
Argo CD isn't deploying anything yet and this repo isn't registered with it.

## Access

| What | Address |
|---|---|
| UI and API | `https://10.0.0.251` (LoadBalancer, pinned by the `metallb.io/loadBalancerIPs` annotation; see `../metallb/README.md`) |
| In cluster | `argocd-server.argocd.svc` |

The server runs with TLS on and a self-signed certificate, so the browser warns. Plain HTTP on port 80 redirects
(307) to HTTPS.

The first admin password is in the `argocd-initial-admin-secret` Secret (user `admin`):

```bash
kubectl -n argocd get secret argocd-initial-admin-secret -o jsonpath='{.data.password}' | base64 -d; echo
```

If you've changed the admin password, that Secret may be out of date; Argo CD recommends deleting it once you have.

## Sign-in through Keycloak (2026-12-23)

The login page has a "Log in via Keycloak" button (realm `homelab`, client `argocd`, with PKCE). It was set up by hand on the
running install, so nothing in this repo creates it:

- `argocd-cm`: `url: https://10.0.0.251` and an `oidc.config` that points at `http://10.0.0.236:8080/realms/homelab`. The client secret is
  referenced as `$oidc.keycloak.clientSecret`, a key in the Secret `argocd-secret`.
- `argocd-rbac-cm`: `g, admin@localhost, role:admin` (the Keycloak user `sam`) and an empty `policy.default`, so no other Keycloak user gets in.
- The local `admin` account still works as a way back in. If the install is redone, these three settings have to be redone too.


## Installing it from scratch

The standard install, pinned to the version running here:

```bash
kubectl create namespace argocd
kubectl apply -n argocd --server-side -f https://raw.githubusercontent.com/argoproj/argo-cd/v3.4.1/manifests/install.yaml
kubectl -n argocd patch svc argocd-server -p '{"spec":{"type":"LoadBalancer"},"metadata":{"annotations":{"metallb.io/loadBalancerIPs":"10.0.0.251"}}}'
```

## Using it with this repo

The repo is public (`https://github.com/sfugarino/manifests`), so Argo CD can read it without credentials. A
minimal Application looks like this; set `path` to a directory of plain manifests:

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: example
  namespace: argocd
spec:
  project: default
  source:
    repoURL: https://github.com/sfugarino/manifests.git
    targetRevision: master
    path: <directory>
  destination:
    server: https://kubernetes.default.svc
    namespace: <namespace>
  syncPolicy:
    automated: {prune: false, selfHeal: false}
```

Be careful before syncing any directory here. Many hold Helm values files, README files, scripts and
`*.example` files rather than plain manifests, and several apps depend on secrets created by scripts
(`create-credentials.sh`) and on settings changed live rather than in git, so a sync could revert them.

## Checked (2026-12-23)

- All 7 Argo CD pods are running, and `https://10.0.0.251/` returns 200.
- Not checked: a login, the admin password, or syncing an application.
