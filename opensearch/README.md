# OpenSearch (not deployed)

[OpenSearch](https://opensearch.org/) from its official Helm chart, with a LoadBalancer. **Nothing is running.**
As of 2026-12-23 there is no `opensearch` namespace, pod, Service, PVC or Helm release. It was set up in March 2026 as
the search backend for OpenRAG (`../openrag/values.yaml` expects it at
`opensearch-cluster-master.opensearch.svc.cluster.local`). OpenSearch Dashboards, its web UI, is in
`../opensearch-dashboards/`.

> **Passwords.** The admin password used to be committed in this directory's files, in a public repo, and the
> repo history was cleaned afterwards. Treat that password as exposed and don't reuse it. `values.yaml` now has a
> `CHANGE-ME` placeholder, and `test.sh` reads `$OPENSEARCH_PASSWORD`.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Chart values: cluster name `opensearch-cluster`, 1 replica, `singleNode: false`, listening on all addresses, a LoadBalancer Service, and the initial admin password as `OPENSEARCH_INITIAL_ADMIN_PASSWORD` |
| `install.sh` | `helm upgrade --install opensearch opensearch/opensearch -f values.yaml -n opensearch --create-namespace` |
| `test.sh` | A `curl` against `https://192.168.1.117:9200` as `admin` with `--insecure` |
| `default-values.yaml` | The chart's defaults, for reference |
| `../opensearch-dashboards/` | A vendored copy of the Dashboards chart (3.5.0) and a `secret.example.yaml` for its login and cookie |

## Deploy

```bash
helm repo add opensearch https://opensearch-project.github.io/helm-charts
read -rs OPENSEARCH_PASSWORD; export OPENSEARCH_PASSWORD       # type a strong password; it is not written to any file
helm upgrade --install opensearch opensearch/opensearch -f values.yaml \
  --set 'extraEnvs[0].value='"$OPENSEARCH_PASSWORD" -n opensearch --create-namespace
```

`install.sh` runs the same command without the `--set`, so the pod would start with the `CHANGE-ME` placeholder.

Better: keep the password out of the file by putting it in a Secret and passing it with `extraEnvs` and
`valueFrom.secretKeyRef`. The initial admin password must meet OpenSearch's complexity rules (length, case, digits
and a symbol), or the pod will fail to start.

## Problems to fix first

- **`test.sh` uses an old address.** `192.168.1.117` isn't on the current network (`10.0.0.0/24`). Use the Service's
  LoadBalancer address, once you have it, and a CA-signed certificate instead of `--insecure` (see
  `../cert-manager/README.md`).
- **The node setting.** OpenSearch needs `vm.max_map_count` of at least 262144 on the host. The chart's
  `sysctlInit` is disabled by default, and these values don't enable it. Check the target node, or enable the init
  container (it needs a privileged container).
- **One replica with `singleNode: false`.** It works as a one-node cluster, but the chart is set up for three. A
  single node can't keep replicas of its shards, so the index health shows yellow. Use `singleNode: true` for one node.
- **Memory.** The default heap is 512 MB and the memory request is only 100Mi. Raise both together (the heap
  should be about half of the memory limit).
- **Storage.** The chart creates a persistent volume of 8Gi on the default StorageClass (`longhorn`). That is small
  for vector indexes. Set `persistence.size`.
- **The LoadBalancer is open to the LAN** on port 9200 with only the admin login in front of it, and it would
  take an address from the MetalLB pool (see `../metallb/README.md`). Use a ClusterIP Service if only OpenRAG
  connects.
- **Unpinned chart.** `install.sh` has no `--version`. Pin one.
- **Backups.** Longhorn has no backup target (see `../longhorn/README.md`); use OpenSearch snapshots to somewhere
  off the cluster.

## Checked (2026-12-23)

- The `opensearch` namespace doesn't exist, and no OpenSearch workload or volume is in the cluster.
- Not checked: the chart's current version, or `vm.max_map_count` on the nodes.
