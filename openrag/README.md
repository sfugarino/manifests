# OpenRAG

A Helm chart (version 0.1.0, OpenRAG 0.8.2) for [OpenRAG](https://github.com/langflow-ai/openrag), an open-source agentic
RAG platform that combines Langflow, OpenSearch and Docling. Deployed 2026-12-24 in namespace `openrag` (Helm release
`openrag`), with sign-in through Keycloak at `http://10.0.0.203`. This is a copy of the chart with this cluster's values and
two small changes to it (below).

| Part | Where | Notes |
|---|---|---|
| Frontend | `openrag-openrag-frontend:3000` | Behind the oauth2-proxy (`sso.yaml`), which holds the LAN address |
| Backend | `openrag-openrag-backend:8000` | ClusterIP |
| Langflow | `openrag-openrag-langflow:7860` | The `openrag-langflow` image with OpenRAG's flows; ClusterIP |
| OpenSearch | `opensearch/` | One node, the vector and text index (`../opensearch/README.md`); its web UI is `../opensearch-dashboards/` |
| Docling | `docling/` | Document parser, CPU (`../docling/README.md`) |
| Models | Ollama (`ollama/`) | Chat `qwen3.8:latest`, embeddings `nomic-embed-text:latest` |

## Files

| File | Purpose |
|---|---|
| `Chart.yaml`, `templates/`, `values.yaml` | The chart and this cluster's values |
| `secrets.example.yaml` | Template for `secrets.yaml` (git-ignored): the OpenSearch password, the Langflow superuser password and secret key, and the backend session secret |
| `sso.yaml` | oauth2-proxy and the `openrag` LoadBalancer at `10.0.0.203`: Keycloak sign-in in front of the frontend. Not part of the chart |
| `db-backup.yaml` | Nightly CronJob `langflow-db-backup`: an online SQLite backup of `langflow.db`, applied with `kubectl`, not part of the chart (see [Known gaps](#known-gaps)) |
| `screen-shots/` | Two screenshots of setting up Langflow and an LLM provider in the app |
| `nfs-provisioner.sh`, `nfs-unprovision.sh`, `nfs-values.yaml` | **Not used.** An NFS provisioner for `192.168.1.83`, which isn't on this network |

## Deploy

Deploy `../opensearch/` and `../docling/` first, then:

```bash
cp secrets.example.yaml secrets.yaml      # git-ignored; fill in real values (the OpenSearch one is in Secret opensearch-admin)
helm upgrade --install openrag . -n openrag --create-namespace -f values.yaml -f secrets.yaml
kubectl apply -f sso.yaml
```

`sso.yaml` also needs the Keycloak client `openrag` (redirect `http://10.0.0.203/oauth2/callback`, PKCE S256) and a Secret
`oauth2-proxy` (`client-secret`, `cookie-secret`) in namespace `openrag`, both made by hand. See `../keycloak/README.md` and
`../redis/portal.yaml`, the same pattern. `secrets.yaml` holds: `global.opensearch.password`, `langflow.auth.superuserPassword`,
`langflow.auth.secretKey` (must be a URL-safe base64 32-byte Fernet key, not hex) and `backend.auth.sessionSecret`.

## What was changed from the original values

- **Pinned `0.8.2`** (stable, amd64 and arm64) instead of `latest`.
- **Langflow on** (`langflow.enabled: true`, `flows.loadDefaults: true`): the flows come from GitHub on first start. The old
  standalone Langflow (`../langflow/`) is a separate thing.
- **Storage:** every PVC uses `longhorn`, ReadWriteOnce (the NFS classes and ReadWriteMany don't exist here). Documents 10Gi,
  Langflow 5Gi, config and keys 1Gi each. The chart's `data` volume is off (`backend.persistence.data.enabled: false`): no pod mounted it. The sample documents are on (`loadDefaults: true`, `ingestSampleData: true`).
- **Placement:** all pods on `turing-four` instead of `turing-six`, because the backend and Langflow share a ReadWriteOnce
  volume and `turing-six` is busy with the GPU services.
- **Limits:** backend and Langflow have a 4Gi memory limit (they were 16Gi and 8Gi).
- **Models:** agent and embeddings use the local Ollama (`ollama.ollama.svc`), not Anthropic and OpenAI.
- **Services:** the frontend and Langflow are ClusterIP; the Ingress stays off.
- **Langflow SSRF allow-list:** Langflow refuses to call hostnames that resolve to private addresses, which includes every Service
  in this cluster (`Hostname ollama.ollama.svc.cluster.local resolves to blocked IP address(es)`, so no Ollama models were listed).
  `langflow.extraEnv` (added to `templates/langflow/deployment.yaml`) sets `LANGFLOW_SSRF_ALLOWED_HOSTS` to the Ollama, Docling and
  OpenSearch and backend Service names. A new in-cluster URL needs adding there.
- **`securityContext: {}`**: the Langflow image starts as root and drops to uid 1000 itself, so pinning `runAsUser` made it
  crash with `PermissionError ... os.setgid`.
- **Changed in the chart:** `templates/backend/deployment.yaml` now takes `backend.extraEnv`, which `values.yaml` uses to set
  `OPENSEARCH_NODE_COUNT_CHECK_ENABLED=false`. It sets `OPENRAG_BACKEND_INTERNAL_URL` to the real Service name: the default is the docker-compose name `openrag-backend`, which doesn't
  resolve here, so Langflow's "OpenRAG LLM" component failed with `Name or service not known` (shown as "Connection error" in the chat).
  It also sets `OPENRAG_OPENSEARCH_NUMBER_OF_REPLICAS=0` (default 2): OpenRAG creates its indices with two replicas and resets
  them at every start, which leaves the one-node cluster yellow. Without it the backend waits for a three-node OpenSearch, never finishes starting
  and gets restarted by its probe. `templates/storage/data-pvc.yaml` now checks `persistence.data.enabled` (it checked
  `persistence.config.enabled`), so the unused data volume can be switched off.

## Gotchas

- **Ollama's NetworkPolicy** allows only some clients; the `openrag` namespace was added to `../ollama/networkpolicy.yaml`.
  Without that the backend and Langflow can't reach the models.
- **The Langflow secret key must be a Fernet key.** A hex string makes Langflow log `Fernet key must be 32 url-safe base64-encoded bytes`.
- **The first start is slow:** the Langflow image is about 1 GB, and the backend waits for Langflow and OpenSearch.
- **Cookies:** if sign-in loops (`ERR_TOO_MANY_REDIRECTS`), clear cookies for `10.0.0.236` and `10.0.0.203`, or use a private window.
- **Empty knowledge base ("Model call limits exceeded: run limit (15/15)"):** with no documents, the agent calls its search tool
  again and again until it hits its limit of 15 model calls. Add documents first. The three sample PDFs (`docling.pdf`,
  `ibm_anthropic.pdf`, `warmup_ocr.pdf`) are downloaded into the documents volume on first start, but OpenRAG only ingests them
  during onboarding. To ingest later, from inside the cluster:
  `kubectl -n openrag exec deploy/openrag-openrag-backend -c backend -- python3 -c 'import urllib.request,json;print(urllib.request.urlopen(urllib.request.Request("http://localhost:8000/upload_path",data=json.dumps({"path":"/app/openrag-documents"}).encode(),headers={"Content-Type":"application/json"})).read())'`
  (this works because OpenRAG is in no-auth mode; check progress at `/tasks/<task_id>`). `warmup_ocr.pdf` always fails with "No text
  content could be extracted": it is an image-only OCR warm-up file. `openrag-documentation.pdf` is gone from upstream, so the
  chart's file list no longer has it. The download init container ignores the volume's `lost+found` directory (a fresh Longhorn
  volume has one, and it used to make the container think the folder was full).
- **The language model is chosen in OpenRAG's Settings** and is stored in the config volume, so it overrides `appConfig` in
  `values.yaml`. It was set to `qwen3.5:2b` by the onboarding screen, and that 2B model got stuck in repetition loops that kept the
  GPU busy for minutes. It is now `qwen3.8:latest` (changed in `/app/config/config.yaml` on the volume). Ollama starts one
  `llama-server` per loaded model, so a chat plus its embedding model is always two processes.
- **A 17 GB chat model on the Jetson is slow**, and Ollama may need to load or swap it. `qwen3.5:2b` is faster but weaker at tool use.
  Change the model in the OpenRAG settings page, or `appConfig.agent.llmModel` in `values.yaml`.
- **Old credentials:** `values.yaml` used to hold passwords and an API key in a public repo. They were removed and the history cleaned,
  but treat those values as exposed. The live ones are new.

## Known gaps

- Backups (set up 2026-12-28): the volumes are in the nightly Longhorn backup to the NAS (`../longhorn/README.md`), and
  `db-backup.yaml` copies Langflow's `langflow.db` at 06:40 cluster-local time (US Eastern) (SQLite backup API, integrity-checked) into
  `/app/data/db-backups/` on its volume, keeping 7. The OpenSearch index isn't dumped: it's small and rebuilt from the documents.
  A restore of the copy wasn't tried. Keep the CronJob's image tag in step with the chart.
- No authentication on the backend, Langflow or Docling inside the cluster, and OpenRAG's own RBAC is off (the backend logs
  `RBAC enforcement is DISABLED`). Keycloak guards only the frontend address.
- Everything is on one node (`turing-four`), and the images are not hosted in the private registry.
- HTTP only on the LAN.

## Checked (2026-12-24)

- Backend, frontend, Langflow, OpenSearch (green) and Docling are Running; from the backend pod, the frontend, Langflow,
  Docling and Ollama all answer, and `/health` is ok.
- `http://10.0.0.203` redirects to the Keycloak form for client `openrag`.
- Not checked: signing in through a browser, ingesting a document, or asking the agent a question.
