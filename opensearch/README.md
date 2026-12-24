# OpenSearch

[OpenSearch](https://opensearch.org/) from its official Helm chart (3.11.0, OpenSearch 3.10.1), one node, as the search
and vector store for OpenRAG (`../openrag/`). Deployed 2026-12-24 in namespace `opensearch`, reachable only inside the
cluster at `opensearch-cluster-master.opensearch.svc:9200` over HTTPS (the chart's demo certificate), user `admin`.
OpenSearch Dashboards, a web UI, is in `../opensearch-dashboards/` (deployed, at `http://10.0.0.204` behind Keycloak).

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Chart values: `singleNode: true`, a 1g heap in a 2Gi/3Gi memory request/limit, a 20Gi Longhorn volume, pinned to `turing-three`, `node.store.allow_mmap: false`, ClusterIP Service, the admin password from Secret `opensearch-admin` |
| `install.sh` | Creates the Secret if missing (random password, never in a file) and runs `helm upgrade --install` |
| `test.sh` | Cluster health, run from inside the pod |
| `default-values.yaml` | The chart's defaults, for reference |
| `../opensearch-dashboards/` | The Dashboards chart (vendored), its Secret template and the Keycloak proxy |

## Deploy

```bash
helm repo add opensearch https://opensearch-project.github.io/helm-charts
./install.sh
./test.sh
```

Read the admin password back with
`kubectl -n opensearch get secret opensearch-admin -o jsonpath='{.data.password}' | base64 -d`. The OpenRAG chart gets the
same password through its git-ignored `../openrag/secrets.yaml`, so after changing it update both and restart the
OpenSearch pod. The initial admin password must meet OpenSearch's complexity rules (the generated one does).

## Notes

- **One node, so `singleNode: true`.** That skips OpenSearch's bootstrap checks and the index health is green. OpenRAG's
  backend expects three nodes unless told otherwise; the OpenRAG values turn that check off (`../openrag/README.md`).
- **`vm.max_map_count` is 65530** on the nodes (OpenSearch wants 262144). Rather than a privileged init container,
  `node.store.allow_mmap: false` makes OpenSearch read its files normally, which is slower but needs no host change.
- **Placement:** `turing-three` (16 GB). Its Longhorn volume has three replicas, but the pod is pinned to the node.
- **The Service is ClusterIP**: the old values put a LoadBalancer on the LAN with only the admin login in front.
  The security plugin and its demo certificate are on; no CA-signed certificate yet.
- **The old admin password** was committed in this directory in a public repo, and the history was cleaned afterwards.
  Treat it as exposed. The live password is new and random.

## Known gaps

- **jvector plugin (needed by OpenRAG).** OpenRAG creates its `documents` index with the `jvector` k-NN engine, which the stock image
  doesn't have: onboarding failed with `Invalid engine: jvector` ("Failed to initialize OpenSearch index after onboarding").
  `values.yaml` now has an init container that swaps the `opensearch-knn` and `opensearch-neural-search` plugins for the jvector builds
  (`opensearch-project/opensearch-jvector` and `IBM/neural-search-jvector`, release `3.10.1.0`), the same swap OpenRAG's own image
  makes. It copies the plugins directory into an emptyDir mounted over the real one, and caches the downloads on the data volume
  (`.plugin-cache`), so a restart needs GitHub only the first time. The first start needs access to `github.com`. When the image
  tag changes, change `V` in the init script to the matching release, or the pod won't start. OpenRAG's own image is OpenSearch
  3.8.0, which is why it isn't used here: the data is 3.10.1 and can't be downgraded.
- **OpenRAG sign-in to OpenSearch (`openrag-auth.sh`).** OpenRAG's backend signs a JWT for each request, and Langflow passes it to
  OpenSearch. OpenRAG's own image adds an OpenID auth domain for this when it starts; the stock image doesn't, so every Langflow
  call returned `401` and the chat showed "Connection error". `openrag-auth.sh` downloads the live security config, adds
  `openid_auth_domain` (it fetches the keys from `http://openrag-openrag-backend.openrag.svc.cluster.local:8000/.well-known/openid-configuration`)
  and uploads only the `config` type. The setting lives in the `.opendistro_security` index on the data volume, not in git, so run
  the script again if that volume is ever wiped. `admin` basic login (and Dashboards) is unchanged.
- **Single node and replicas.** Indices that OpenRAG creates with replicas stay yellow on one node. `openrag_dls_principals` was
  set to `number_of_replicas: 0` by hand; check `_cat/indices` after onboarding.
- **Demo accounts.** On 2026-12-24 the demo users `anomalyadmin`, `kibanaro`, `logstash`, `readall` and `snapshotrestore` were deleted
  with `DELETE /_plugins/_security/api/internalusers/<name>` as `admin`. `kibanaserver` is a reserved resource, so the API refuses to
  delete or change it. Its password was replaced with a random one instead: download the live config with
  `securityadmin.sh -r -cd <dir>` (flags `-icl -nhnv -cacert config/root-ca.pem -cert config/kirk.pem -key config/kirk-key.pem`),
  put a hash from `hash.sh` into the `kibanaserver` entry of the downloaded `internal_users_*.yml`, and upload only that file with
  `securityadmin.sh -f <file> -t internalusers`. Never upload the image's own `internal_users.yml`, which would bring the demo users
  back and reset `admin`. The new password is in Secret `opensearch-kibanaserver` (key `password`). Dashboards signs in with the
  `admin` account from `opensearch-dashboard-secret`, so nothing needed updating there. `admin` has a random password.

- No backups: Longhorn has no backup target (`../longhorn/README.md`), and no OpenSearch snapshot repository is set up.
  The documents OpenRAG ingests can be ingested again, but the index and any chat history are lost with the volume.
- Not a cluster: one node can't keep replicas, and a node failure stops OpenRAG until the volume is reattached.
- The chart's demo certificate is self-signed, and the OpenRAG backend connects without verifying it.

## Checked (2026-12-24)

- The pod is Running and the cluster health is green with one data node (`../openrag/` connects and creates its indices).
