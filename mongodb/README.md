# MongoDB (not deployed)

Files for running MongoDB 8.2 as a TLS-enabled replica set with the MongoDB Kubernetes Operator (the
`MongoDBCommunity` resource), as a base for trying MongoDB Search. **Nothing is running.** As of 2026-12-23 the
`mongodb` namespace holds no pods, no `MongoDBCommunity` resource and no operator; it has only leftovers from
May 2026 (below). The setup follows MongoDB's sample guide.

> **Passwords.** `set-env.sh` used to set the admin, user and search-sync passwords as short literals in a public
> repo, and the same words are probably in the three Secrets still in the namespace (not read). The scripts now
> require `MDB_ADMIN_USER_PASSWORD`, `MDB_USER_PASSWORD` and `MDB_SEARCH_SYNC_USER_PASSWORD` in the environment, so
> export strong random values before you `source set-env.sh`, and replace the old Secrets.

## Files

| File | Purpose |
|---|---|
| `set-env.sh` | Environment variables for the other scripts: namespace `mongodb`, resource name `mdbc-rs`, 2 members, version 8.2.0, secret names, and the three user passwords |
| `install-operator.sh` | Installs the operator with Helm (`mongodb/mongodb-kubernetes`), then creates the three password Secrets |
| `mongodb.yaml` | The `MongoDBCommunity` resource `mdbc-rs`: 2-member replica set, TLS on, SCRAM auth, and users `mdb-admin` (root), `mdb-user` (read/write on `sample_mflix`) and `search-sync-source` |
| `cert` | A public CA certificate (`mdbc-rs-selfsigned-ca`, self-signed). **Expired 2026-05-18.** No private key in it. |
| `../mongo/pvc.yaml` | An unrelated PVC `mongodb-pvc` (15Gi, `local-path`) for a namespace `asp-net` that doesn't exist. Copied from a Stack Overflow answer. Not used. |

## What is left in the cluster

| What | State |
|---|---|
| Namespace `mongodb` | Exists, 217 days old |
| Secrets `mdb-admin-user-password`, `mdb-user-password`, `mdbc-rs-search-sync-source-password` | Present |
| CRDs (`mongodbcommunity`, `mongodb`, `mongodbsearch`, `mongodbusers`, `opsmanagers`, `clustermongodbroles`, ...) | Installed May 2026 |
| Service `operator-webhook` | Present, with nothing behind it |
| Operator Deployment, MongoDB pods, PVCs | None |

## What the resource expects

- **TLS:** `mongodb.yaml` references a certificate Secret `mdbc-rs-tls` and a ConfigMap `mdbc-rs-ca-configmap`.
  `set-env.sh` names cert-manager issuers for them (`mdbc-rs-selfsigned-cluster-issuer`, `mdbc-rs-cluster-issuer`),
  but none of those objects exists now. You'd create them with cert-manager first (see `../cert-manager/README.md`).
- **Horizons:** `replicaSetHorizons` uses the hostnames `mdbc0.external.com` and `mdbc0.internal.com`, which are
  placeholders from the sample. Replace them, or remove them if clients only connect from inside the cluster.
- **Storage:** no `volumeClaimTemplates` are set, so the operator's default would apply. Choose a storage class
  yourself (`longhorn` for failover, `local-path` for speed on one node).
- **Resources:** each member asks for about 1.5 CPUs and 2Gi of memory in total, for the `mongod` and agent containers.
- **Agent logging** is `DEBUG`, which is noisy.

## If you want to deploy it

```bash
source set-env.sh
./install-operator.sh          # operator and password Secrets (it needs `helm repo add mongodb https://mongodb.github.io/helm-charts`)
kubectl apply -n mongodb -f mongodb.yaml
```

Do the password and TLS fixes above first. This hasn't been run against the current cluster, so expect to adjust it.

## Cleaning up

If you don't plan to use it, delete the namespace (this removes the three Secrets) and the CRDs:

```bash
kubectl delete namespace mongodb
kubectl get crd | grep mongodb.com      # then delete these by name
```

## Checked (2026-12-23)

- The namespace holds no pods, operator or `MongoDBCommunity` resource.
- No other directory in this repo mentions MongoDB, and no pod has a `mongodb://` URL in its spec.
- Not checked: the contents of the Secrets.
