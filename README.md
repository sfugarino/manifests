# manifests

Kubernetes manifests and notes for a **k3s homelab on a Turing Pi cluster**: ARM single-board computers, two
NVIDIA Jetson boards for GPU work, and an x86 LattePanda. Everything here runs on one cluster, with
Longhorn for storage, MetalLB for LAN addresses and the NGINX Gateway Fabric for HTTPS ingress.

Most directories have their own `README.md` that says what is deployed, how it is reached, what was tested, and
what is still rough. The READMEs describe what the cluster is actually running, so where a directory says
"not deployed" or "superseded", believe it.

## Things worth a look

- **Jetson GPU time-slicing on k3s** ([`gpu/`](gpu/), [`jupyter/`](jupyter/)): two Jetson boards run
  different container runtimes (Docker and containerd); the NVIDIA device plugin shares each GPU between four
  pods, and JupyterHub offers a CPU and a GPU profile with a custom PyTorch image.
- **TensorFold model switcher** ([`tensorfold/`](tensorfold/)): an LLM engine on a Jetson, with a small
  backend and an Angular front end for switching models, rolling back when one fails to start, and deleting
  cached models.
- **A private registry without NFS** ([`docker-registry/`](docker-registry/)): `registry:3` on a Longhorn
  volume, pulled from every node through `localhost:30500`, with a per-namespace pull secret.
- **HTTPS for LAN services** ([`cert-manager/`](cert-manager/), [`nginx-gateway/`](nginx-gateway/),
  [`rabbitmq/`](rabbitmq/)): a private CA issues certificates automatically for Gateway API listeners.
- **Honest operations notes**: [`longhorn/`](longhorn/), [`prometheus/`](prometheus/) and
  [`vault/`](vault/) say plainly what is not persistent or not backed up.

## Directories

**Platform**

| Directory | What |
|---|---|
| [`metallb/`](metallb/) | LoadBalancer addresses for the LAN |
| [`gpu/`](gpu/) | NVIDIA device plugin and GPU time-slicing for the two Jetson boards |
| [`longhorn/`](longhorn/) | Replicated block storage |
| [`cert-manager/`](cert-manager/) | Certificates, with a private CA for LAN services |
| [`nginx-gateway/`](nginx-gateway/) | Gateway API ingress (NGINX Gateway Fabric) |
| [`metrics-server/`](metrics-server/) | `kubectl top` (a k3s built-in) |
| [`system-upgrade/`](system-upgrade/) | Rolling k3s upgrades with a Plan |
| [`keda/`](keda/) | Event-driven autoscaling (installed, no scalers yet) |
| [`argocd/`](argocd/) | Argo CD (installed, no applications yet) |
| [`prometheus/`](prometheus/), [`dashboard/`](dashboard/) | Metrics, Grafana dashboards, the Kubernetes dashboard |

**Services**

| Directory | What |
|---|---|
| [`keycloak/`](keycloak/) | Identity provider with PostgreSQL |
| [`vault/`](vault/) | Vault, standalone with file storage |
| [`minio/`](minio/) | S3-compatible object storage |
| [`rabbitmq/`](rabbitmq/) | RabbitMQ through the cluster operator |
| [`docker-registry/`](docker-registry/) | Private container registry |
| [`jupyter/`](jupyter/) | JupyterHub with CPU and Jetson GPU profiles |
| [`tensorfold/`](tensorfold/) | LLM engine and model switcher |
| [`ollama/`](ollama/), [`open-webui/`](open-webui/) | Small models on the Jetson GPU, and the chat front end |
| [`comfyui/`](comfyui/) | Image generation (SDXL) on the Jetson GPU, with TensorFold and Ollama nodes |
| [`mcp/`](mcp/) | Model Context Protocol servers for Kubernetes and MinIO |

**Written up but not deployed:** [`loki/`](loki/), [`redis/`](redis/), [`mysql/`](mysql/),
[`mongodb/`](mongodb/), [`opensearch/`](opensearch/), [`traefik/`](traefik/), [`homepage/`](homepage/). **Old files kept for reference:** [`postgres/`](postgres/).

Also documented, not deployed: [`vllm/`](vllm/), [`langflow/`](langflow/).
Other directories ([`opensearch-dashboards/`](opensearch-dashboards/) and a few more) have no README yet.

## Secrets

No secrets are committed. Passwords and keys are created at install time:

- `create-credentials.sh` scripts (Keycloak, MinIO, the registry) generate random passwords into Kubernetes Secrets.
- Files that need a secret ship as `*.example.yaml`. Copy one, fill it in, and keep the copy out of git (the
  root `.gitignore` already covers the usual names, plus `*.key`, `*.pfx` and `htpasswd`).
- Don't put real addresses or passwords in a pull request or an issue.

## Using this repo

These are manifests for one specific cluster, so expect to change hostnames, IP addresses (`10.0.0.x`), node
names, storage classes and node labels such as `homelab/stateful=true`. Read a directory's README before applying
its files: some say not to apply certain files (for example [`postgres/`](postgres/), which is superseded).

## License

[MIT](LICENSE)
