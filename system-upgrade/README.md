# system-upgrade

[Rancher's system-upgrade-controller](https://github.com/rancher/system-upgrade-controller) (v0.21.1) and a `Plan`
that upgrades k3s on the agent nodes one at a time, namespace `system-upgrade`.

## Files

| File | Purpose |
|---|---|
| `crd.yaml` | The `Plan` CRD (`plans.upgrade.cattle.io`) |
| `system-upgrade-controller.yaml` | Namespace (pod security `privileged`), ServiceAccount, RBAC, controller settings and the controller Deployment |
| `k3s-agent-plan.yaml` | The `k3s-agent` Plan: upgrades agent nodes to a pinned k3s version |

## Install

```bash
kubectl apply -f crd.yaml
kubectl apply -f system-upgrade-controller.yaml
kubectl apply -f k3s-agent-plan.yaml
```

The controller is a plain manifest install, not a Helm release. It runs on a control-plane node (`turing-one`) and
polls plans every 15 minutes. Upgrade jobs run privileged and are deleted 15 minutes after they finish.

## The k3s agent plan

`k3s-agent-plan.yaml` is safe to leave applied: it does nothing until a node carries the label
`k3s-upgrade=true`, and it never touches control-plane nodes.

| Setting | Value |
|---|---|
| Target version | `v1.37.2+k3s1` (pinned in `spec.version`) |
| Upgrade image | `rancher/k3s-upgrade` |
| Concurrency | 1 node at a time |
| Node handling | **Cordon**, not drain. Restarting the k3s agent leaves running containers up, and a drain would stall on Longhorn's instance-manager PodDisruptionBudgets. The job uncordons the node when it finishes. |
| Selector | `k3s-upgrade=true` and not a control-plane node |

### Upgrade the agents

1. Set `spec.version` in `k3s-agent-plan.yaml` to the new release, and apply it.
2. Label the nodes to upgrade:
   ```bash
   kubectl label node <node> k3s-upgrade=true
   ```
3. Watch it work through them, one at a time:
   ```bash
   kubectl -n system-upgrade get plan,jobs
   kubectl get nodes
   ```
4. Remove the label from each node when it's done, so the next version bump doesn't upgrade it unannounced:
   ```bash
   kubectl label node <node> k3s-upgrade-
   ```

### Before you label a node

- **Upgrade the control plane first.** Agents must not be newer than the server. This plan doesn't do that
  (see below).
- **Nodes with local-only data.** `turing-six` and `turing-five` run apps on `local-path` volumes and the Jetson
  GPU stack. Check their pods afterwards. Restarting the agent shouldn't stop running containers.
- **Start with one node.** Concurrency 1 already serialises the rollout, but labelling a single, less critical node
  first lets you check the new version before the rest follow.

## Not covered

- **The control-plane node** (`turing-one`) has no plan; it isn't upgraded by this directory. A server plan would
  look like the agent one with a `control-plane` selector, and a single control plane means the API is down while
  it restarts.
- **Non-k3s upgrades**, such as the OS and kernel on each node.

## Current state (checked 2026-12-23)

- The controller is running (1 replica, on `turing-one`).
- The `k3s-agent` plan is `Complete` for `v1.37.2+k3s1` (resolved 2026-12-18).
- All 11 nodes report kubelet `v1.37.2+k3s1`.
- No node has the `k3s-upgrade` label, and there are no upgrade jobs.
- Not checked: running a new upgrade.
