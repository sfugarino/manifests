# kubernetes

`dashboard-user.yaml` creates an `admin-user` ServiceAccount in the `kubernetes-dashboard` namespace and binds it to the `cluster-admin` ClusterRole, so it can sign in to the Kubernetes Dashboard with full access.

The Dashboard itself (namespace `kubernetes-dashboard`) is installed separately; this directory only holds the user.

```bash
kubectl apply -f dashboard-user.yaml
```

Get a short-lived sign-in token:

```bash
kubectl -n kubernetes-dashboard create token admin-user
```

`cluster-admin` can do anything in the cluster. Treat the token like a root credential and do not paste it into chats or commit it.
