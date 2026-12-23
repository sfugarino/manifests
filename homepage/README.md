# Homepage (not deployed)

Manifests for [Homepage](https://gethomepage.dev/), a start page / dashboard with Kubernetes cluster and node
widgets. **Nothing is running.** As of 2026-12-23 the cluster has no Homepage Deployment, Service, ConfigMap,
ServiceAccount or ClusterRole (the namespace `default` holds only `my-func2-app-http` and the `kubernetes` Service),
and no node carries the `homepage=true` label the pod needs. The files date from January 2026 and are Homepage's
sample Kubernetes install with one or two edits.

## Files

| File | Purpose |
|---|---|
| `homepage-deploy.yaml` | Deployment: `ghcr.io/gethomepage/homepage:latest` (pulled every time), 1 replica, port 3000, config mounted from the ConfigMap; nodeSelector `homepage: "true"` |
| `homepage-config.yaml` | ConfigMap `homepage` with the sample config: placeholder services pointing at `http://localhost/`, a GitHub bookmark, cluster, node and resource widgets, a DuckDuckGo search box, and `kubernetes.yaml` in `cluster` mode |
| `homepage-sc.yaml` | The ServiceAccount `homepage` |
| `homepage-secret.yaml` | A `kubernetes.io/service-account-token` Secret for that ServiceAccount (no token value in the file; the cluster fills it in) |
| `homepage-cr.yaml` | A ClusterRole and binding: read `namespaces`, `pods` and `nodes`, Ingresses, Traefik IngressRoutes, Gateway API `httproutes` and `gateways`, and `metrics.k8s.io` nodes and pods |
| `homepage-service.yaml` | A LoadBalancer Service on port 3000 |
| `config.yaml` | Not a manifest: the output of `kubectl describe configmap homepage` saved to a file, the same content as `homepage-config.yaml` |

Everything is created in the `default` namespace.

## Problems to fix before deploying

- **The allowed host is wrong.** `HOMEPAGE_ALLOWED_HOSTS` is `192.168.1.104:3000,192.168.1.104`, an address that
  isn't on this network (`10.0.0.0/24`). Homepage rejects requests whose host isn't listed, so it would refuse every
  visit. Set it to the Service's LoadBalancer address and port, or the hostname you'll use.
- **No node has the label.** `homepage=true` isn't on any node, so the pod would stay Pending. Use the
  `homelab/stateful=true` group, or label a node.
- **The config is only a sample.** The services all point at `localhost`. Replace them with the cluster's real
  addresses (see the tables in `../metallb/README.md`), or let Homepage discover them from `HTTPRoute` resources.
- **Unpinned image.** `latest` with `imagePullPolicy: Always`. Pin a version.
- **The namespace is `default`.** Move it to its own namespace.
- **No authentication.** Homepage has no login, and with the cluster widgets on it shows node names and usage to
  anyone on the LAN. The Service would also take a MetalLB address.
- **The ClusterRole is broader than needed.** It names Traefik `ingressroutes` and Ingresses, neither of which this
  cluster uses (see `../nginx-gateway/README.md` for what it does use).
- **The ServiceAccount's `secrets:` entry** is the legacy way to attach a token, and recent Kubernetes versions
  create no token Secret on their own; the separate Secret in `homepage-secret.yaml` covers it.

## Deploy

```bash
kubectl apply -f homepage-sc.yaml -f homepage-secret.yaml -f homepage-cr.yaml \
              -f homepage-config.yaml -f homepage-deploy.yaml -f homepage-service.yaml
```

After you've fixed the allowed host and the node selector above. This has not been run against the current cluster.

## Checked (2026-12-23)

- No Homepage objects exist in the cluster, and no node has the label `homepage=true`.
- Not checked: whether the current Homepage image still accepts this config.
