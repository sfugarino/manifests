# Kubernetes MCP Server

`mcp.yaml` deploys [kubernetes-mcp-server](https://github.com/containers/kubernetes-mcp-server), a **Model Context Protocol (MCP)** server that lets an LLM client (such as Open WebUI) inspect and operate the cluster through tool calls. Access is limited by RBAC: broad read access, Secrets denied, and a small, explicit set of write actions.

## What gets installed

| Resource | Name | Purpose |
|---|---|---|
| Namespace | `mcp-tools` | Holds all MCP resources |
| ServiceAccount | `k8s-mcp-sa` | The identity the server uses with the Kubernetes API |
| ClusterRoleBinding | `k8s-mcp-readonly` | Binds the built-in `view` role (read access to namespaced resources) |
| ClusterRole + Binding | `k8s-mcp-cluster-reader` | Read access to cluster-scoped resources that `view` doesn't cover: nodes, PVs, StorageClasses, CSINodes, VolumeAttachments, CRDs, `metrics.k8s.io`, and add-on CRDs (KEDA, MetalLB, Gateway API) |
| ClusterRole + Binding | `k8s-mcp-writer` | Limited write access (see below) |
| ConfigMap | `k8s-mcp-config` | Server `config.toml` |
| Deployment | `kubernetes-mcp-server` | 1 replica, `quay.io/containers/kubernetes_mcp_server:latest` |
| Service | `kubernetes-mcp-server` | `LoadBalancer` on port **8080**, `externalTrafficPolicy: Local` (keeps the client address so the policy below works) |
| NetworkPolicy | `kubernetes-mcp-server-ingress` | Only the Open WebUI pods and the workstation `10.0.0.226` may connect (added 2026-12-23) |

### Permissions

The server can do what **both** its config and RBAC allow. `read_only = false` turns on the write tools, but RBAC still sets the upper limit.

**Read** (`get`, `list`, `watch`):

| Source | Resources |
|---|---|
| `view` (built-in) | Most namespaced resources: pods, logs, deployments, services, configmaps, events, jobs, ingresses, PVCs, plus CRDs that aggregate into `view` (e.g. cert-manager Certificates) |
| `k8s-mcp-cluster-reader` | `nodes`, `persistentvolumes` |
| | `storageclasses`, `csinodes`, `volumeattachments` (storage.k8s.io) |
| | `customresourcedefinitions` |
| | `nodes`, `pods` metrics (metrics.k8s.io, `get`/`list` only) |
| | All resources in `keda.sh` (ScaledObjects, ScaledJobs, TriggerAuthentications) |
| | All resources in `metallb.io` (IPAddressPools, L2Advertisements, BGPPeers) |
| | All resources in `gateway.networking.k8s.io` (Gateways, HTTPRoutes, GatewayClasses) |

**Secrets are never readable.** `view` doesn't grant access to them, and `denied_resources` blocks them in the server config as well.

> Note: MetalLB `BGPPeer` objects can store a BGP password in plain text. None exist today. If you add any, narrow the `metallb.io` rule to `ipaddresspools` and `l2advertisements`.

**Write** (`k8s-mcp-writer`, these actions only):

| Resource | Verbs |
|---|---|
| `pods` | create, delete, patch |
| `pods/exec` | create, get |
| `deployments` (apps) | patch |
| `configmaps` | update, patch |
| `nodes` | delete |

> ⚠️ `nodes: delete` and `pods/exec` are powerful. Any model that can reach this endpoint can use them, so keep the server off untrusted networks (see [Security](#security)).

### Server config (`config.toml`)

```toml
port = "8080"
bind_address = "0.0.0.0"
read_only = false
toolsets = ["core", "config", "helm"]

[[denied_resources]]
group = ""
version = "v1"
kind = "Secret"
```

## Install

Prerequisites: `kubectl` access with cluster-admin rights (needed to create ClusterRoles), and a LoadBalancer provider (for example, MetalLB or the k3s ServiceLB) if you want an external IP.

```bash
kubectl apply -f mcp.yaml

# Wait for the server to become ready
kubectl -n mcp-tools rollout status deploy/kubernetes-mcp-server

# Get the external IP
kubectl -n mcp-tools get svc kubernetes-mcp-server
```

Check that it works (replace `<IP>` with the `EXTERNAL-IP`):

```bash
# Health check: expect 200
curl -s -o /dev/null -w "%{http_code}\n" http://<IP>:8080/healthz

# MCP handshake: expect an SSE "event: message" containing serverInfo
curl -s -X POST http://<IP>:8080/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
```

### Endpoints

| Path | Use |
|---|---|
| `/mcp` | **Streamable HTTP** MCP endpoint. Use this one. |
| `/healthz` | Liveness/health check |
| `/sse` | Not served by this build (returns 404). Use `/mcp`. |

### Updating config

After you edit the ConfigMap in `mcp.yaml`, re-apply it and restart the server, because the config is only read at startup:

```bash
kubectl apply -f mcp.yaml
kubectl -n mcp-tools rollout restart deploy/kubernetes-mcp-server
```

### Uninstall

```bash
kubectl delete -f mcp.yaml
```

## Use with Open WebUI

Open WebUI (v0.6.31 and later; this cluster runs `v0.13.5`) has built-in support for MCP servers over Streamable HTTP, so you don't need a proxy.

### 1. Pick the URL

Open WebUI runs in the same cluster, so the in-cluster DNS name is the preferred URL:

```
http://kubernetes-mcp-server.mcp-tools.svc.cluster.local:8080/mcp
```

You can also use the LoadBalancer IP (`http://<EXTERNAL-IP>:8080/mcp`). That URL also works for clients outside the cluster.

### 2. Register the server

1. In Open WebUI, open **Admin Panel → Settings → External Tools**.
2. Click **+** (Add Connection).
3. Set:
   - **Type:** `MCP (Streamable HTTP)`
   - **URL:** the URL from step 1, ending in `/mcp`
   - **Auth:** `None` (the server does not require a token)
   - **ID / Name:** e.g. `kubernetes`
4. Click **Verify Connection**, then **Save**.

### 3. Enable it in a chat

1. Choose a model that supports **tool calling**. In this setup, good Ollama options are `qwen3`, `llama3.1`/`3.2`, `mistral-nemo`, and `gpt-oss`.
2. In the model's settings (**Workspace → Models → edit → Advanced Params**), set **Function Calling** to `Native`. Native mode gives much more reliable multi-step tool use than the default prompt-based mode.
3. In the chat box, click the **tools (➕ / wrench)** icon and turn on the `kubernetes` server. You can also enable it by default for a model under **Workspace → Models → Tools**.

### 4. Example prompts

- "List all pods that aren't Running, across all namespaces."
- "Which nodes are under the most memory pressure right now?"
- "Show recent warning events in the `open-webui` namespace."
- "What Helm releases are installed and in which namespaces?"
- "Get the logs from the ollama pod and summarize any errors."
- "Restart the `open-webui` deployment." (uses `deployments: patch`)

## Troubleshooting

### Server side

```bash
kubectl -n mcp-tools get pods,svc
kubectl -n mcp-tools logs deploy/kubernetes-mcp-server --tail=50
kubectl -n mcp-tools describe pod -l app=kubernetes-mcp-server
```

Healthy logs show `server session connected` followed by `session initialized` for each client connection. Sessions that connect and disconnect right away are normal: Open WebUI makes a short probe request before it opens the real session.

| Symptom | Likely cause | Fix |
|---|---|---|
| `EXTERNAL-IP` stuck on `<pending>` | No LoadBalancer provider | Use the in-cluster DNS URL, install MetalLB, or switch the Service to `NodePort` |
| Pod `CrashLoopBackOff` | Invalid `config.toml` | Check `kubectl logs`, fix the ConfigMap, re-apply, then restart |
| Pod OOMKilled | 256Mi limit is too small for a large cluster or Helm listings | Raise `resources.limits.memory` |
| Tool returns `forbidden: User "system:serviceaccount:mcp-tools:k8s-mcp-sa" cannot ...` | RBAC working as designed: the action is not granted | Add the verb/resource to `k8s-mcp-writer` (or `-cluster-reader`) only if you really want to allow it |
| Secrets requests fail | Blocked on purpose by `denied_resources` | Expected behavior |
| Node/pod metrics fail | `metrics-server` not installed | `kubectl top nodes` should work first; install metrics-server |
| Helm tools return nothing for some releases | Helm stores release data in Secrets, which are denied | Expected with this config. Remove the Secret deny only if you accept the risk |

Check exactly what the ServiceAccount is allowed to do:

```bash
kubectl auth can-i --list --as=system:serviceaccount:mcp-tools:k8s-mcp-sa
kubectl auth can-i delete pods --as=system:serviceaccount:mcp-tools:k8s-mcp-sa -n default
```

### Open WebUI side

| Symptom | Likely cause | Fix |
|---|---|---|
| **Verify Connection** fails | Wrong URL, or `/sse` used instead of `/mcp` | Use `.../mcp`. Test it from inside the Open WebUI pod (below) |
| Wrong connection type | Set to `OpenAPI` instead of `MCP (Streamable HTTP)` | Change the type. This server does not expose an OpenAPI spec |
| Server connects but the model never calls tools | Model lacks tool calling, or Function Calling is `Default` | Use a tool-capable model and set Function Calling to `Native` |
| Model invents cluster data | Tool not enabled in this chat | Turn on the `kubernetes` tool in the chat's tools menu |
| Tool calls time out | Large responses (e.g. all pods cluster-wide) or a slow model | Narrow the question (namespace, label), or raise the Ollama context/timeout |
| Context overflow / truncated answers | Tool output exceeds the model's `num_ctx` | Raise `num_ctx` in the model settings, or ask narrower questions |

Test the MCP server from Open WebUI's own network path:

```bash
kubectl -n open-webui exec deploy/open-webui -- \
  curl -s -o /dev/null -w "%{http_code}\n" \
  http://kubernetes-mcp-server.mcp-tools.svc.cluster.local:8080/healthz
```

If `curl` isn't in the image, use `python3 -c "import urllib.request;print(urllib.request.urlopen('http://kubernetes-mcp-server.mcp-tools.svc.cluster.local:8080/healthz').status)"`.

## MinIO MCP server (`minio-mcp.yaml`)

A second MCP server, the official [AIStor MCP server](https://github.com/minio/mcp-server-aistor) (`quay.io/minio/aistor/mcp-server-aistor`), gives the model access to the cluster's MinIO object store.

| Setting | Value |
|---|---|
| URL (in-cluster) | `http://minio-mcp-server.mcp-tools.svc.cluster.local:8090/mcp` |
| Transport | Streamable HTTP, no auth |
| MinIO user | `mcp-server` with the `mcp-readwrite` policy (never root) |
| Flags | `--allow-write` only. No `--allow-delete` or `--allow-admin` |
| Network | ClusterIP + NetworkPolicy: **only the Open WebUI pod can connect** |

**Can do:** list buckets and objects, read metadata, tags, and versions, create presigned URLs, create buckets, upload objects (`text_to_object`, `upload_object`), and set object or bucket tags.
**Cannot do:** delete objects or buckets, or use admin functions. These are blocked twice: the server doesn't expose those tools, and the MinIO policy has no delete actions (a delete attempt with this user returns `Access Denied`).

### Install

The credentials live only in Secrets and are never committed:

```bash
SK=$(openssl rand -hex 24)
kubectl -n minio     create secret generic minio-mcp-user        --from-literal=accessKey=mcp-server --from-literal=secretKey="$SK"
kubectl -n mcp-tools create secret generic minio-mcp-credentials --from-literal=accessKey=mcp-server --from-literal=secretKey="$SK"
unset SK

kubectl apply -f minio-mcp.yaml
kubectl -n minio logs job/minio-mcp-user-setup     # expect: policy created, user added, policy attached
kubectl -n mcp-tools rollout status deploy/minio-mcp-server
```

The setup Job (`minio-mcp-user-setup`) creates the policy and user with `mc` and runs on `turing-two`. To change the policy or rotate the key, update the ConfigMap or Secrets, then run `kubectl -n minio delete job minio-mcp-user-setup && kubectl apply -f minio-mcp.yaml`. If you rotate the key, also restart the server with `kubectl -n mcp-tools rollout restart deploy/minio-mcp-server`.

To allow deletes, add `--allow-delete` to the Deployment args **and** add `s3:DeleteObject` / `s3:DeleteBucket` to the policy.

### Open WebUI

Add it like the Kubernetes server: **Admin Panel → Settings → External Tools → +**, Type `MCP (Streamable HTTP)`, URL as above, Auth `None`, ID `minio`.

### Troubleshooting

| Symptom | Fix |
|---|---|
| `Connection refused` from anything except Open WebUI | Expected: the NetworkPolicy blocks it. Add a `from` rule if another client needs access |
| Tools return `Access Denied` | The action isn't in `mcp-readwrite`. Add it to the ConfigMap and re-run the setup Job |
| `set_object_tags` → "Missing or invalid tags" | `tags` must be a JSON **string**, e.g. `"{\"env\":\"dev\"}"`. Tool-calling models usually get this right after one retry |
| Pod stuck `ImagePullBackOff` | Check which node it's on. It's excluded from `latte-panda` because that node's DNS is broken |

## GitHub MCP server (hosted, read-only)

Nothing runs in the cluster for this one. Open WebUI connects directly to **GitHub's hosted MCP server** using the read-only URL:

| Setting | Value |
|---|---|
| URL | `https://api.githubcopilot.com/mcp/readonly` |
| Auth | `Bearer` + fine-grained personal access token |
| Token scope | Only `sfugarino/manifests`. Read access to Contents, Issues, Pull requests, and Actions (plus Metadata) |
| Expiry | 90 days. Rotate before it expires (see below) |

Read-only is enforced twice. The `/readonly` URL makes GitHub's server expose only read tools (29 tools, none that create, update, merge, or delete), and the token itself has no write permissions.

**Can do:** read files and directory listings, search code, read commits and branches, read issues and PRs (including diffs and reviews), and read Actions workflow runs and logs.

### Setup / token rotation

1. Create a fine-grained token at <https://github.com/settings/personal-access-tokens/new> with the scope above.
2. In Open WebUI, go to **Admin Panel → Settings → External Tools**, then add (or edit) the `github` connection:
   - Type `MCP (Streamable HTTP)`, URL as above, Auth `Bearer`, and paste the token.
3. Click **Verify Connection** and **Save**. Then delete the old token on GitHub.

To allow writes later (for example, letting the model open PRs), drop `/readonly` from the URL **and** give the token `Contents: Read and write` + `Pull requests: Read and write`. Both are needed.

### Troubleshooting

| Symptom | Fix |
|---|---|
| Verify fails with `401` | Token expired or revoked. Rotate it |
| Tools work but return `404` / "Not Found" for the repo | The token isn't scoped to that repo. Edit its repository access |
| Verify times out | Open WebUI can't reach the internet. Check egress from the `open-webui` pod |

## Security

- The server has **no authentication**, so access is limited by the NetworkPolicy `kubernetes-mcp-server-ingress` (Open WebUI and `10.0.0.226` only; checked from a pod in another namespace and from a node, both blocked). To let another LAN device in, add its address to the policy's `ipBlock` list in `mcp.yaml` and apply it. Don't remove `externalTrafficPolicy: Local` from the Service, or the policy can no longer tell LAN clients apart. Anyone allowed through can use every tool that RBAC allows, including deleting pods and nodes and running commands in pods with `exec`.
- The `LoadBalancer` Service exposes the server on the LAN. If only Open WebUI needs it, change the Service `type` to `ClusterIP` and use the in-cluster DNS URL.
- **Read-only mode:** delete the `k8s-mcp-writer` ClusterRole and Binding, set `read_only = true`, then re-apply and restart.
- The image is pinned to `:latest`. Pin a specific tag for reproducible deploys.
