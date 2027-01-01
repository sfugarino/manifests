# manifests

Kubernetes manifests and notes for a **k3s homelab on a Turing Pi cluster**: ARM single-board computers, two
NVIDIA Jetson boards for GPU work, and an x86 LattePanda. Everything here runs on one cluster, with
Longhorn for storage, MetalLB for LAN addresses and the NGINX Gateway Fabric for HTTPS ingress.

Every directory has its own `README.md` that says what is deployed, how it is reached, what was tested, and
what is still rough. The READMEs describe what the cluster is actually running, so where a directory says
"not deployed" or "superseded", believe it.

## Architecture

![Cluster architecture: clients, entry and sign-in, applications, the 11 nodes, and cluster services, storage and backup](docs/architecture.png)

Requests come in over the LAN to a MetalLB address, pass the Keycloak sign-in (through an oauth2-proxy or the app's own
OIDC support), and reach pods that the scheduler spreads across the 11 nodes. Longhorn provides replicated volumes on the
nodes' own disks, and backs them up nightly to a NAS. Pods move between nodes, so the diagram shows layers, not which pod is on which node.

### Network

![Cluster network: home LAN, MetalLB addresses, the overlay inside the cluster, the 11 nodes, and who may talk to what](docs/network.png)

All 11 nodes share one flat LAN behind the router. MetalLB (layer 2) gives each of the 26 LoadBalancer Services its own LAN
address, and Flannel's VXLAN overlay carries pod traffic between nodes. `turing-one` is the only control-plane node.
Addresses are left out of the picture on purpose. The router's DHCP pool still overlaps the MetalLB ranges
(shrinking it is pending).

## Things worth a look

- **Jetson GPU time-slicing on k3s** ([`gpu/`](gpu/), [`jupyter/`](jupyter/)): two Jetson boards run
  different container runtimes (Docker and containerd); the NVIDIA device plugin shares each GPU between four
  pods, and JupyterHub offers a CPU and a GPU profile with a custom PyTorch image.
- **TensorFold model switcher** ([`tensorfold/`](tensorfold/)): an LLM engine on a Jetson, with a small
  backend and an Angular front end for switching models, rolling back when one fails to start, and deleting
  cached models.
- **A private registry without NFS** ([`docker-registry/`](docker-registry/)): `registry:3` on a Longhorn
  volume, pulled from every node through `localhost:30500`, with a per-namespace pull secret.
- **Cluster Admin console** ([`cluster-admin/`](cluster-admin/)): an Angular web app with a Node API for cluster health, nodes,
  pods with a log viewer, workloads (restart, scale, run a CronJob), events, MetalLB addresses, storage and a `kubectl` prompt.
  It runs with a least-privilege ServiceAccount (no Secrets), keeps an audit log, and signs in through Keycloak.

  [![Cluster Admin overview](cluster-admin/SCREENSHOTS/overview.png)](cluster-admin/)
- **Start page** ([`homepage/`](homepage/)): [Homepage](https://gethomepage.dev/) at one LAN address, with a link and a
  green or red dot for each portal and CPU and memory widgets for the cluster and nodes. It's pinned, read-only in the
  cluster, and behind Keycloak sign-in. The README explains why a few tiles have no dot (traffic policy and
  NetworkPolicies).
- **One sign-in for the app UIs** ([`keycloak/`](keycloak/)): Open WebUI, Grafana, JupyterHub, Argo CD, MinIO, Vault,
  RabbitMQ, TensorFold, the Redis portal, OpenRAG, OpenSearch Dashboards, Cluster Admin and Homepage all use Keycloak. Apps that can't do OIDC sit behind
  an oauth2-proxy ([`tensorfold/`](tensorfold/), [`redis/`](redis/), [`openrag/`](openrag/), [`opensearch-dashboards/`](opensearch-dashboards/), [`cluster-admin/`](cluster-admin/), [`homepage/`](homepage/)).
- **HTTPS for LAN services** ([`cert-manager/`](cert-manager/), [`nginx-gateway/`](nginx-gateway/),
  [`rabbitmq/`](rabbitmq/), [`ntfy/`](ntfy/)): a private CA issues certificates automatically for Gateway API listeners.
  ntfy needed it because browsers only allow desktop notifications on HTTPS pages.
- **Honest operations notes**: [`longhorn/`](longhorn/), [`prometheus/`](prometheus/) and
  [`vault/`](vault/) say plainly what is not persistent or not backed up.

## Directories

Every directory has a `README.md`.

**Platform**

| Directory | What |
|---|---|
| [`metallb/`](metallb/) | LoadBalancer addresses for the LAN |
| [`gpu/`](gpu/) | NVIDIA device plugin and GPU time-slicing for the two Jetson boards |
| [`longhorn/`](longhorn/) | Replicated block storage |
| [`k3s-backup/`](k3s-backup/) | Nightly copy of the control-plane datastore and server token to the NAS |
| [`cert-manager/`](cert-manager/) | Certificates, with a private CA for LAN services |
| [`nginx-gateway/`](nginx-gateway/) | Gateway API ingress (NGINX Gateway Fabric) |
| [`metrics-server/`](metrics-server/) | `kubectl top` (a k3s built-in) |
| [`coredns/`](coredns/) | Cluster DNS made highly available (2 replicas, off the GPU boards) |
| [`system-upgrade/`](system-upgrade/) | Rolling k3s upgrades with a Plan |
| [`keda/`](keda/) | Event-driven autoscaling (installed, no scalers yet) |
| [`argocd/`](argocd/) | Argo CD (installed, no applications yet) |
| [`prometheus/`](prometheus/) | Prometheus, Alertmanager and Grafana |
| [`dashboard/`](dashboard/) | Grafana dashboards for Ollama and TensorFold, and the Kubernetes dashboard user |

**Running services**

| Directory | What |
|---|---|
| [`keycloak/`](keycloak/) | Identity provider with PostgreSQL; the app UIs sign in through it |
| [`vault/`](vault/) | Vault, standalone with file storage |
| [`minio/`](minio/) | S3-compatible object storage |
| [`mssql/`](mssql/) | SQL Server (Azure SQL Edge) on ARM |
| [`rabbitmq/`](rabbitmq/) | RabbitMQ through the cluster operator |
| [`openrag/`](openrag/), [`opensearch/`](opensearch/), [`docling/`](docling/) | OpenRAG (agentic RAG on Langflow) with its own OpenSearch and Docling Serve, using Ollama for models, behind Keycloak sign-in |
| [`opensearch-dashboards/`](opensearch-dashboards/) | OpenSearch's web UI, behind Keycloak sign-in |
| [`redis/`](redis/) | Password-protected Redis, plus a RedisInsight portal behind Keycloak sign-in |
| [`homepage/`](homepage/) | Start page with links and up/down dots for every portal, plus cluster and node widgets, behind Keycloak sign-in |
| [`cluster-admin/`](cluster-admin/) | Angular web console: cluster health, nodes, pods and logs, workload actions, events, storage and a kubectl prompt, behind Keycloak sign-in |
| [`docker-registry/`](docker-registry/) | Private container registry |
| [`jupyter/`](jupyter/) | JupyterHub with CPU and Jetson GPU profiles |
| [`tensorfold/`](tensorfold/) | LLM engine and model switcher |
| [`ollama/`](ollama/), [`open-webui/`](open-webui/) | Small models on the Jetson GPU, and the chat front end |
| [`comfyui/`](comfyui/) | Image generation (SDXL) on the Jetson GPU, with TensorFold and Ollama nodes |
| [`mcp/`](mcp/) | Model Context Protocol servers for Kubernetes and MinIO, and the ArduDeck ground station with its MCP bridge |
| [`ntfy/`](ntfy/) | Self-hosted push notifications for alerts; the web app is served over HTTPS so browser notifications work |
| [`azurite/`](azurite/) | Azure Storage emulator (Blob, Queue, Table) |
| [`my-func2-app/`](my-func2-app/) | An Azure Functions app |

**Written up but not deployed**

| Directory | What |
|---|---|
| [`loki/`](loki/) | Log storage and collection (Loki and Alloy) |
| [`langflow/`](langflow/) | Standalone Langflow with its own Postgres and Keycloak sign-in: deployed and tested 2026-12-24, then removed; ready to redeploy |
| [`vllm/`](vllm/), [`llama-cpp/`](llama-cpp/), [`onyx/`](onyx/) | Other LLM serving and search options |
| [`mysql/`](mysql/), [`mongodb/`](mongodb/) | Databases |
| [`traefik/`](traefik/) | Traefik as a Gateway API controller |

## Secrets

No secrets are committed. Passwords and keys are created at install time:

- `create-credentials.sh` scripts (Keycloak, MinIO, Redis, the registry) generate random passwords into Kubernetes Secrets.
- Files that need a secret ship as `*.example.yaml`. Copy one, fill it in, and keep the copy out of git (the
  root `.gitignore` already covers the usual names, plus `*.key`, `*.pfx` and `htpasswd`).
- Don't put real addresses or passwords in a pull request or an issue.

## Using this repo

These are manifests for one specific cluster, so expect to change hostnames, IP addresses (`10.0.0.x`), node
names, storage classes and node labels such as `homelab/stateful=true`. Read a directory's README before applying
its files: some warn against applying certain files.

## License

[MIT](LICENSE)
