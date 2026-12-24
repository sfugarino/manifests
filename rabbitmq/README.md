# RabbitMQ

A single-node RabbitMQ 4.x broker managed by the
[RabbitMQ Cluster Operator](https://github.com/rabbitmq/cluster-operator), namespace `rabbitmq-system`.

## Install

```bash
./install.sh
```

It applies the pinned operator release (`v2.23.3`), waits for it, creates the broker and the NodePort
service, and adds the Prometheus monitors. It is safe to re-run.

## Layout

| File | Purpose |
|---|---|
| `install.sh` | Operator, broker, external service, monitors |
| `rabbitmqcluster.yaml` | The `RabbitmqCluster`: 1 replica, 50Gi Longhorn volume, 1 CPU / 2Gi, plugins `rabbitmq_management`, `rabbitmq_shovel`, `rabbitmq_prometheus` |
| `ingress.yaml` | Management UI through NGINX Gateway Fabric: an `NginxProxy`, a `Gateway` (HTTP and HTTPS listeners, certificate from the `homelab-ca` issuer) and two `HTTPRoute`s for `rabbitmq.home.arpa`, on LoadBalancer IP `10.0.0.200`. Plain HTTP redirects to HTTPS. |
| `service-nodeport.yaml` | External AMQP on NodePort 30672 |
| `rabbitmq-servicemonitor.yaml` | Prometheus scrape of the broker (ports 15692, plus per-queue metrics) |
| `rabbitmq-cluster-operator-podmonitor.yml` | Prometheus scrape of the operator |

## Access

| What | Address |
|---|---|
| AMQP (in cluster) | `rabbitmqcluster.rabbitmq-system.svc:5672` |
| AMQP (LAN) | `<node IP>:30672` |
| Management UI (LAN) | `https://rabbitmq.home.arpa` (needs a DNS or hosts entry for `10.0.0.200`, and your browser must trust the CA; see `../cert-manager/README.md`). `http://` redirects with a 301. |
| Prometheus metrics | pod port `15692` |

Any node IP works for the AMQP NodePort. The UI hostname needs an entry such as
`10.0.0.200 rabbitmq.home.arpa` in your DNS or hosts file; a request with any other Host header gets a 404.
`10.0.0.200` is in the second MetalLB range (10.0.0.200-221), so the router's DHCP range must exclude it.

### Credentials

The operator generates the admin login. Nothing is stored in git.

```bash
kubectl -n rabbitmq-system get secret rabbitmqcluster-default-user -o jsonpath='{.data.username}' | base64 -d; echo
kubectl -n rabbitmq-system get secret rabbitmqcluster-default-user -o jsonpath='{.data.password}' | base64 -d; echo
```

Apps in the cluster can read the same secret (`username`, `password`, `host`, `port`).

## Sign-in through Keycloak (2026-12-23)

The management UI (`https://rabbitmq.home.arpa`) has a Keycloak login (realm `homelab`, client `rabbitmq-management`). The plugin
`rabbitmq_auth_backend_oauth2` is enabled and `rabbitmqcluster.yaml` carries the `auth_oauth2.*` and `management.oauth_*` settings. The settings
use Keycloak's **HTTPS** address, `https://10.0.0.236:8443`, because the plugin refuses a plain-HTTP issuer. RabbitMQ checks Keycloak's
certificate against the private CA, which is mounted from the ConfigMap `homelab-ca` (created by hand, public certificate only):

```bash
kubectl -n rabbitmq-system create configmap homelab-ca --from-file=ca.crt=<(kubectl -n cert-manager get secret homelab-ca -o jsonpath='{.data.tls\.crt}' | base64 -d)
```

The Keycloak user `sam` holds the realm role `rabbitmq-admin`, which gives the administrator tag and full permissions in the UI; other Keycloak users get
no permissions. Applications are unaffected: `auth_backends` lists the OAuth backend first and the internal one second, so AMQP clients still log in with their
usual user and password, and the UI's local login still works (`management.oauth_disable_basic_auth = false`). If Keycloak is down, use the local
login. After changing the plugin list the broker needs a restart (delete the pod), because it drops auth backends whose plugin was disabled at boot.
Definitions were exported before the change (`rabbitmqctl export_definitions`); the broker held one user and no queues.

## Scheduling and storage

- The pod only runs on nodes labelled `rabbitmq=true` (currently `turing-two`). Label a node to move it:
  `kubectl label node <node> rabbitmq=true`.
- Data is on a Longhorn PVC (`persistence-rabbitmqcluster-server-0`). Deleting the `RabbitmqCluster` deletes it.
- The memory high watermark is 60% of the 2Gi limit, so the broker blocks publishers before the container is OOM-killed.

## Tested

- Operator and broker start; the broker is on `turing-two`, version 4.3.4.
- Through the gateway (`10.0.0.200`, Host `rabbitmq.home.arpa`): the UI page returns 200, another Host returns 404, and the management API answers with the login.
- AMQP port `30672` is open on the node IPs.
- Created a queue, published a message, read it back and deleted the queue through the management API.
- The Prometheus endpoint returns metrics (322 `rabbitmq_*` series).
- Prometheus targets are `up` for the broker (`serviceMonitor/rabbitmq-system/rabbitmq`) and the operator (`podMonitor/.../rabbitmq-cluster-operator`).
- Not tested: failover (there is one replica).

## Changes from the original files

- Removed the hardcoded `admin`/`admin` login; the operator-generated secret is used instead.
- The memory watermark was an absolute 2GB, equal to the container limit; it is now relative (0.6).
- Added the install script and NodePort service; the broker ServiceMonitor is now in git, and both monitors carry `release: prometeus-stack` and a namespace to match the Prometheus selector.
