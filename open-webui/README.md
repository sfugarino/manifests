# Open WebUI

Open WebUI v0.13.5 (the CUDA image), namespace `open-webui`: a chat front end for the models in this cluster.

> **There is no login.** `WEBUI_AUTH` is `False`, so anyone on the LAN who can reach `http://10.0.0.239` can use
> Open WebUI, read the stored chats and change its settings. Turn auth on before exposing it further.

> **Telemetry is off.** The Deployment used to export OpenTelemetry traces and metrics to `http://198.168.1.101:4317`,
> which looks like a typo for `192.168.1.x` and is a public address. It was switched off on 2026-12-23 (`ENABLE_OTEL`,
> `ENABLE_OTEL_TRACES` and `ENABLE_OTEL_METRICS` are `"false"`, and the endpoint was removed), in both the cluster and
> `deployment.yaml`.

## What is deployed

| | |
|---|---|
| Deployment | `open-webui`, 1 replica, strategy `Recreate` (one pod on a ReadWriteOnce volume with SQLite inside) |
| Image | `ghcr.io/open-webui/open-webui:v0.13.5-cuda`. Keep the `-cuda` tag: it was chosen on purpose, and the image is 4.7 GiB, so a pull on a new node takes a long time. |
| Node | Any `homelab/stateful=true` node (it is on `turing-four` today), with a soft preference away from other stateful apps. Not `turing-six`: its Jetson kernel has no iSCSI, so Longhorn can't attach volumes there. |
| Address | `http://10.0.0.239` (Service `open-webui-tcp`, LoadBalancer port 80 to 8080, pinned by annotation; see `../metallb/README.md`) |
| Storage | PVC `open-webui-longhorn-pvc` (Longhorn, 10Gi, about 934 MB used) at `/app/backend/data`: the database, uploads and the vector store |
| Resources | Requests 1 CPU and 1Gi; limits 2 CPUs and 3Gi |

## Settings in the Deployment

These only **seed a fresh install**. **The live Deployment doesn't have them:** `deployment.yaml` defines the `RAG_*`, `TASK_*`
and `ENABLE_*_GENERATION` variables, but they were never applied to the cluster, so the running app uses what is saved in its
database. Applying the file adds the variables without changing saved settings. Once a value is saved in the app (Admin settings), the copy in its database
(`webui.db`) wins over the environment variable.

| What | Setting |
|---|---|
| Document embeddings | `nomic-embed-text:latest` through Ollama at `http://10.0.0.246:11434`, so they run on `turing-six`'s GPU (see `../ollama/README.md`). Changing the model means re-indexing, because the vector size must match the stored collections. |
| Background tasks | Chat titles and search queries run on `qwen3.5:2b` in Ollama, with thinking off. With it on, a title took over 120 seconds. This keeps them off TensorFold's GPU. Tag and follow-up generation are off. |
| Web search | RAG web search is enabled |

The chat models themselves are not set here. Their connections are stored in the app's database.

## Files

| File | State |
|---|---|
| `deployment.yaml` | **In use.** The Deployment. |
| `service.yaml` | **In use.** The LoadBalancer Service. |
| `longhorn-pvc.yaml` | **In use.** The data volume. |
| `namespace.yaml` | The namespace. |
| `gotc-values.yaml`, `default-gotc-values.yaml` | Grafana Kubernetes-monitoring chart values (Alloy and OTLP receivers). Not used by Open WebUI and not installed. |
| `values.yaml`, `gotl-values.yaml` | Empty. |
| `nfs-provisioner.sh` | An NFS provisioner for `192.168.1.83`. NFS isn't used in this cluster, and the address isn't on the current network. |
| `temp.json`, `tmp.json` | Saved `kubectl get -o json` dumps of a namespace that was stuck terminating in January. No use. |

## History

- On 2026-12-18 the data moved from a `local-path` volume on `turing-six` to Longhorn, with matching checksums. The old
  claim was deleted the same day, so there is no fallback copy.
- The data directory also holds `vector_db.bak-20261218-minilm`, a backup of the vector store from before the move
  to `nomic-embed-text` embeddings. Delete it when you no longer need to roll back.

## Things to know

- **One replica, and a long start.** A pod move takes minutes, because of the large image and the 180-second liveness
  delay. The Longhorn volume follows the pod to another node.
- **No backups.** Longhorn has no backup target (see `../longhorn/README.md`), so the chats, uploads and vector
  store are on the cluster's disks only.
- The stored data and settings are under `/app/backend/data`; export chats from the UI if you want a copy.

## Checked (2026-12-23)

- The pod is running on `turing-four`, `http://10.0.0.239/` returns 200, and the app reports version 0.13.5.
- The live Deployment has `WEBUI_AUTH=False` and telemetry off; the pod restarted cleanly on `turing-four` and reports 0.13.5.
- Not checked: a chat or an upload.
