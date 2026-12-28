# Ollama

Ollama 0.40.21 on the Jetson `turing-six`, using its GPU, in namespace `ollama`. It serves the small models that
Open WebUI needs (embeddings, chat titles) and a larger default model, while TensorFold (`../tensorfold/`) uses
the same board's memory for the big chat model.

## What is deployed

| | |
|---|---|
| Deployment | `ollama`, image `ollama/ollama:0.40.21` (pinned: GPU backend selection on Jetson changes between releases), 1 replica, strategy `Recreate` |
| Node | `turing-six` (nodeSelector by hostname) with `runtimeClassName: nvidia`, 1 GPU (the node's GPU is time-sliced; see `../gpu/`) |
| Address | `http://10.0.0.246:11434` (LoadBalancer, pinned by annotation; see `../metallb/README.md`) |
| Storage | PVC `ollama-pvc`, **`local-path`, 200Gi**, on `turing-six` only. Models live in `/root/.ollama`. |
| Models | `qwen3.8:latest` (17.7 GB, the default), `qwen3.5:2b` (2.7 GB), `nomic-embed-text:latest` (0.3 GB) |

Settings in `ollama.yaml`: flash attention on, a 32768-token context (auto-sizing would pick 262144 on this
64 GB unified-memory board), two parallel requests, a quantised KV cache (`OLLAMA_KV_CACHE_TYPE=q8_0`, about half
the KV memory; needs flash attention), only one model loaded at a time (`OLLAMA_MAX_LOADED_MODELS=1`), models unloaded
after 10 minutes idle (TensorFold shares the memory), and a persistent CUDA kernel cache. A `postStart` hook loads and warms `qwen3.8` once the server is up and
never fails the container. The pod requests 2 CPUs and 24Gi of memory.

```bash
curl http://10.0.0.246:11434/api/tags
kubectl -n ollama exec deploy/ollama -- ollama list
kubectl -n ollama exec deploy/ollama -- ollama pull <model>      # models come from the registry, not from this repo
```

## Traffic goes through a metrics proxy (not in these manifests)

The `ollama` Service currently selects the **`ollama-proxy`** pods, not the Ollama pod itself, so every request
is measured for Grafana. The proxy reaches the real server through the `ollama-backend` Service. The proxy, the
exporter and their dashboards are in `../dashboard/grafana/`, and so is the `kubectl patch` that routes the
Service through the proxy.

**Re-applying `ollama.yaml` resets the Service selector and bypasses the proxy.** Re-run the patch from
`../dashboard/grafana/README.md` afterwards. If the proxy is down, Ollama is unreachable at its usual address; the
undo patch in the same README restores direct access.

## Who uses it

- **Open WebUI** (`../open-webui/`) reads document embeddings from `http://10.0.0.246:11434` with
  `nomic-embed-text`, and runs background tasks (chat titles, search queries) on `qwen3.5:2b`. Both models must stay
  pulled. Changing the embedding model means re-indexing, because the stored vectors have a fixed size.
- **TensorFold** isn't a client, but shares the board's memory, which is why models unload after 10 minutes.

## Files

| File | State |
|---|---|
| `ollama.yaml` | **In use.** The Deployment and the LoadBalancer Service. |
| `rc.yaml` | The `nvidia` `RuntimeClass` the Deployment refers to. Applied. |
| `ollama-pvc.yaml` | The data PVC. The file says 100Gi but the live claim is 200Gi; `local-path` doesn't enforce the size, so apply this file with care. |
| `ollama2.yaml`, `ollama-pvc2.yaml` | A second Ollama (`ollama2`) pinned to `turing-five`, with its own 100Gi `local-path` PVC. **Not deployed.** It uses `ollama/ollama:latest` and the default runtime, unlike `ollama.yaml`. |
| `ollama-longhorn-pvc.yaml` | A 200Gi Longhorn PVC that doesn't exist in the cluster and isn't used. |
| `ingress.yaml` | An `Ingress` for `ollama.local`. The cluster has no Ingress controller (see `../nginx-gateway/README.md`), so it can't work. |
| `nfs-provisioner.sh` | An NFS provisioner for `192.168.1.67`. NFS isn't used in this cluster, and that address isn't on the current network. |
| `Instructions.txt` | Notes for running `ollama launch claude` against a cluster server, written for Ollama 0.18.0. The server is now 0.40.21, so the pinned version in step 2 is out of date. |
| `default-values.yaml` | Empty. |

## Things to know

- **Models are on one node's disk.** `ollama-pvc` is `local-path` on `turing-six`, so Ollama can't move to another
  node, and a lost disk loses the models. They can be pulled again, but `qwen3.8` is 17.7 GB.
- **Not highly available.** One replica, one node, and `Recreate`: an update means a gap while the model reloads
  (the warm-up can take minutes).
- **No authentication.** `networkpolicy.yaml` limits the proxy pods (what `10.0.0.246` points at) to the workstation
  `10.0.0.226`, Open WebUI, ComfyUI, the `openrag` namespace (added 2026-12-24 for OpenRAG), and Prometheus (metrics port only), and the `ollama` Service has
  `externalTrafficPolicy: Local` so the policy sees real client addresses (added 2026-12-23; a pod in another namespace
  and a node were both blocked). The proxy runs on `latte-panda`, where policies are enforced; they are **not** enforced for
  pods on `turing-six` (the Jetson kernel lacks `xt_physdev`), so the `ollama` backend pod there stays open to other pods.
  Add other LAN clients to the `ipBlock` list. The repo's `ollama.yaml` Service still selects `name: ollama`, while the live one
  selects `app: ollama-proxy`: don't apply that file as is.
- **The image tag is pinned on purpose.** After any version bump, check that the Jetson GPU is still detected
  (`kubectl -n ollama logs deploy/ollama`).

## Checked (2026-12-23)

- The Deployment, exporter and proxy are running. `GET /api/version` returns `0.40.21` and `/api/tags` lists the
  three models through the proxy at `10.0.0.246`.
- The Service selector is `app: ollama-proxy`, and the live PVC is `local-path`, 200Gi, on `turing-six`.
- Not checked: a generation request, or GPU use during one.

## Tuning (2026-12-27)

Measured on `qwen3.8:latest` (200 tokens, temperature 0, thinking off): generation was 18.6 tokens/s before and 19.0
after setting the quantised KV cache, one loaded model and `OLLAMA_NUM_PARALLEL=1`; a 4,200-token prompt ran at 250
tokens/s both times. Single-request speed is bound by memory bandwidth, so these settings save memory and don't
speed generation up. `OLLAMA_NUM_PARALLEL` is back at 2: Ollama multiplies the context by it (2 x 32k of KV cache), so
set it to 1 if only one client uses Ollama and memory is tight.
