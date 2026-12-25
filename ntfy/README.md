# ntfy (self-hosted push notifications)

[ntfy](https://ntfy.sh) server 2.38.4, namespace `ntfy`. Alertmanager publishes cluster alerts to it, and the ntfy app on your
phone subscribes. It replaced the public ntfy.sh for alerts on 2026-12-23, so alert text (node, namespace and pod names) no
longer leaves the LAN.

## What is deployed

| | |
|---|---|
| Deployment | `ntfy`, image `binwiederhier/ntfy:v2.38.4`, 1 replica, strategy `Recreate`, on a `homelab/stateful=true` node (`radxa-dragon-q6a` today) |
| Address | `https://ntfy.home.arpa` (the web app, through the NGINX gateway on `10.0.0.207`; see "Web app over HTTPS" below), `http://10.0.0.201` (LoadBalancer, pinned by annotation; see `../metallb/README.md`) for the phone app, and `http://ntfy.ntfy.svc.cluster.local` in the cluster (what Alertmanager uses) |
| Storage | PVC `ntfy-data` (Longhorn, 1Gi): the message cache (72 hours) and the user database |
| Access | **Deny by default**: every topic needs a login or a token. Signups are off. |
| Users | `alertmanager` (write-only on topic `alerts`, uses a token) and `phone` (read-write on `alerts`) |
| Credentials | In the Secret `ntfy-credentials` (`phone-user`, `phone-password`, `alertmanager-token`). Not in git. |

## Install

```bash
kubectl apply -f ntfy.yaml
```

The users are created inside the pod with the ntfy CLI. The commands I ran:

```bash
kubectl -n ntfy exec deploy/ntfy -- env NTFY_PASSWORD='<password>' ntfy user add --role=user phone
kubectl -n ntfy exec deploy/ntfy -- ntfy access phone alerts read-write
kubectl -n ntfy exec deploy/ntfy -- env NTFY_PASSWORD='<password>' ntfy user add --role=user alertmanager
kubectl -n ntfy exec deploy/ntfy -- ntfy access alertmanager alerts write-only
kubectl -n ntfy exec deploy/ntfy -- ntfy token add --label=alertmanager alertmanager     # prints tk_...
```

Then store the phone password and the token in the Secret `ntfy-credentials`, and put the token into Alertmanager's config
(`../prometheus/README.md`, "Alerting").

## Web app over HTTPS

Browsers only allow desktop notifications on secure origins, so the web app on plain `http://10.0.0.201` says
"Notifications are only supported over HTTPS". `ingress.yaml` adds a Gateway (same pattern as
[`../rabbitmq/ingress.yaml`](../rabbitmq/ingress.yaml)): `https://ntfy.home.arpa` on `10.0.0.207`, with a certificate from the
`homelab-ca` issuer, and `http://ntfy.home.arpa` redirecting to it. ntfy's `base-url` is `https://ntfy.home.arpa` and
`behind-proxy` is on. Added 2026-12-25.

```bash
kubectl apply -f ingress.yaml
kubectl apply -f ntfy.yaml && kubectl -n ntfy rollout restart deploy/ntfy   # config is only read at start
```

Each device that opens the web app needs two things:

1. **A name for the address.** Add `10.0.0.207 ntfy.home.arpa` to `/etc/hosts` (or to your DNS). A request with any other
   Host header on `10.0.0.207` gets a 404.
2. **Trust in the private CA** (`../cert-manager/README.md`). Chrome and Firefox keep their own certificate stores on
   Linux and snap browsers often ignore the system one, so import the CA in the browser itself if it warns about the
   certificate.

The address `http://10.0.0.201` and the in-cluster address keep working: the phone app and Alertmanager are unchanged.
Then click the bell in the web app (or the "Notifications" prompt) and allow notifications for `ntfy.home.arpa`.

## Subscribe from your phone

1. Install the ntfy app.
2. Add the server `http://10.0.0.201`, with user `phone` and the password from the Secret:
   `kubectl -n ntfy get secret ntfy-credentials -o jsonpath='{.data.phone-password}' | base64 -d; echo`
3. Subscribe to the topic `alerts` on that server.

You can also open `https://ntfy.home.arpa` in a browser and log in as `phone` (see the next section).

## Limits to know about

- **It only works on your home network.** The address `10.0.0.201` is a LAN address, so your phone gets alerts only while
  it is on the home Wi-Fi (Android's instant delivery keeps a connection open) or connected to your network by a VPN such
  as WireGuard or Tailscale. Exposing the server to the internet is a separate decision (it needs HTTPS and a hostname).
- **iPhones** only receive instant notifications through ntfy.sh. If you use one, uncomment `upstream-base-url` in
  `ntfy.yaml`: the public server then gets only a message ID, never the content.
- **Plain HTTP.** The login and the messages cross the LAN unencrypted. HTTPS is possible through the gateway with a
  `homelab-ca` certificate (see `../nginx-gateway/README.md`), but then the phone has to trust that CA.
- **No phone calls.** ntfy calls a phone only through ntfy.sh's paid plan, not on a self-hosted server.
- **One replica, one node.** If the node is down, so are alerts until the pod moves. Longhorn has no backups
  (`../longhorn/README.md`), but the data is only a short message cache and the user list.

## Test

```bash
kubectl -n monitoring run amtest --rm -it --restart=Never --image=curlimages/curl -- sh -c 'curl -s -X POST \
  -H "Content-Type: application/json" http://prometeus-stack-kube-prome-alertmanager:9093/api/v2/alerts \
  -d "[{\"labels\":{\"alertname\":\"NotificationTest\",\"severity\":\"warning\"},\"annotations\":{\"summary\":\"test\"}}]"'
```

The push arrives in about 30 seconds.

## Checked (2026-12-23)

- The pod runs, the web UI returns 200 at `http://10.0.0.201`, and anonymous publish, read and other-topic requests all return 403.
- A test alert went from Alertmanager to ntfy, and the `phone` login read it, both in the cluster and through the LoadBalancer.
- Not checked: the phone app itself, or delivery from outside the home network.
