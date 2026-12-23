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
| `service-nodeport.yaml` | External access (see below) |
| `rabbitmq-servicemonitor.yaml` | Prometheus scrape of the broker (ports 15692, plus per-queue metrics) |
| `rabbitmq-cluster-operator-podmonitor.yml` | Prometheus scrape of the operator |
| `gateway.yaml`, `route*.yaml`, `cert-issuer.yaml` | Gateway API / Let's Encrypt examples for `rabbitmq.example.com`. **Not applied.** They need a real hostname, and the Gateway would need a LoadBalancer IP (the pool is full). |

## Access

| What | Address |
|---|---|
| AMQP (in cluster) | `rabbitmqcluster.rabbitmq-system.svc:5672` |
| AMQP (LAN) | `<node IP>:30672` |
| Management UI (LAN) | `http://<node IP>:31672` |
| Prometheus metrics | pod port `15692` |

Any node IP works for the NodePorts. There is no LoadBalancer IP because the MetalLB pool
(10.0.0.236-254) is fully used.

### Credentials

The operator generates the admin login. Nothing is stored in git.

```bash
kubectl -n rabbitmq-system get secret rabbitmqcluster-default-user -o jsonpath='{.data.username}' | base64 -d; echo
kubectl -n rabbitmq-system get secret rabbitmqcluster-default-user -o jsonpath='{.data.password}' | base64 -d; echo
```

Apps in the cluster can read the same secret (`username`, `password`, `host`, `port`).

## Scheduling and storage

- The pod only runs on nodes labelled `rabbitmq=true` (currently `turing-two`). Label a node to move it:
  `kubectl label node <node> rabbitmq=true`.
- Data is on a Longhorn PVC (`persistence-rabbitmqcluster-server-0`). Deleting the `RabbitmqCluster` deletes it.
- The memory high watermark is 60% of the 2Gi limit, so the broker blocks publishers before the container is OOM-killed.

## Tested

- Operator and broker start; the broker is on `turing-two`, version 4.3.4.
- Management API answers on `<node>:31672`; AMQP port `30672` is open.
- Created a queue, published a message, read it back and deleted the queue through the management API.
- The Prometheus endpoint returns metrics (322 `rabbitmq_*` series).
- Prometheus targets are `up` for the broker (`serviceMonitor/rabbitmq-system/rabbitmq`) and the operator (`podMonitor/.../rabbitmq-cluster-operator`).
- Not tested: failover (there is one replica).

## Changes from the original files

- Removed the hardcoded `admin`/`admin` login; the operator-generated secret is used instead.
- The memory watermark was an absolute 2GB, equal to the container limit; it is now relative (0.6).
- Added the install script and NodePort service; the broker ServiceMonitor is now in git, and both monitors carry `release: prometeus-stack` and a namespace to match the Prometheus selector.
