# nginx-ingress (Ingress experiments; not applied)

Two test manifests that use the classic `Ingress` API with `ingressClassName: nginx`. **Neither works on this
cluster.** There is no Ingress controller and no `IngressClass`; NGINX Gateway Fabric (`../nginx-gateway/README.md`)
implements Gateway API only, not `Ingress`. Nothing from here is deployed.

| File | What it is |
|---|---|
| `nginx-deployment-ingress.yaml` | A test `nginx:latest` Deployment pinned to `turing-two`, a Service and an Ingress sending `/` to it |
| `multi-service-ingress.yaml` | One Ingress routing `frontend.local` (to `frontend-service:3000`), `api.local` (`api-service:8080`) and `dashboard.local` (Grafana, Prometheus and a dashboard service) |

The Services these refer to (`frontend-service`, `api-service`, `grafana-service` and so on) don't exist, and `.local`
names need a hosts entry or mDNS on each client. To expose an app, use Gateway API; the pattern is in
`../rabbitmq/ingress.yaml`. These files can be deleted.
