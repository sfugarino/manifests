# Docker registry

A private image registry (`registry:3`) for images built in this lab, such as the Jetson notebook image in `../jupyter/`.
Images are stored on a 50 Gi Longhorn volume. There is no NFS.

## Install

```
./install.sh
```

The first run creates the login (user `admin`, a random password) and keeps it in the cluster, in the secrets
`docker-registry-auth` (htpasswd) and `docker-registry-credentials`. Nothing secret is stored in git. Re-running is safe
and leaves the login alone. Set `REGISTRY_USER` / `REGISTRY_PASSWORD` before the first run to choose your own. To read
the password:

```
kubectl -n docker-registry get secret docker-registry-credentials -o jsonpath='{.data.password}' | base64 -d
```

## Address

| From | Use |
|---|---|
| Any node (pulling images, `docker push` on a node) | `localhost:30500` |
| A pod in the cluster | `docker-registry.docker-registry.svc:5000` |

The service is a `NodePort` on 30500, so every node answers on `localhost:30500`. There is no LoadBalancer IP because
the MetalLB pool is full. The registry speaks plain HTTP with a login. Container runtimes allow HTTP for `localhost`, so
**no per-node configuration is needed**: this works on the containerd nodes and on the Docker nodes (`turing-five`,
`latte-panda`). It also means you shouldn't push from another machine over the LAN, because the login would cross the
network in clear text. Push from a node instead.

## Push an image

Log in once on the node, then tag and push:

```
docker login localhost:30500 -u admin
docker tag jetson-notebook:torch2.9.1 localhost:30500/jetson-notebook:torch2.9.1
docker push localhost:30500/jetson-notebook:torch2.9.1
```

Images are per architecture. The registry holds whatever you push, so build on the architecture you will run on (or push a
multi-arch manifest).

## Pull an image in a workload

The registry needs a login to pull, so create the pull secret in the workload's namespace, then reference it:

```
./pull-secret.sh <namespace>
```

```yaml
spec:
  imagePullSecrets:
  - name: docker-registry-pull
  containers:
  - image: localhost:30500/jetson-notebook:torch2.9.1
```

For JupyterHub, set `singleuser.image.pullSecrets: [docker-registry-pull]` in `../jupyter/values.yaml`, and use the
`localhost:30500/...` image with the default pull policy.

## Tested

- Pushed an image from a pod through `docker-registry.docker-registry.svc:5000` with the login.
- Pulled it by `localhost:30500` with the pull secret on `turing-four` (containerd, arm64), `turing-five` (Docker,
  arm64) and `latte-panda` (Docker, amd64).
- A pod without the pull secret is refused (`pull access denied`).

## Housekeeping

- Deleting is enabled (`REGISTRY_STORAGE_DELETE_ENABLED`). Deleting a manifest doesn't free the space; run the garbage
  collector in the pod: `kubectl -n docker-registry exec deploy/docker-registry -- registry garbage-collect /etc/distribution/config.yml`.
- A `test/busybox:1.36` image from the setup test is still in the registry.
- The old setup used NFS, a self-signed certificate and a hostname `registry-service`. Those files were removed. The
  old `tls.key` and `htpasswd` are still in the git history; they belonged to the previous, unused setup.
