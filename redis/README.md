# Redis

A single password-protected Redis server on a Longhorn volume, plus **Redis portal**: RedisInsight (a web UI)
behind Keycloak sign-in. Deployed 2026-12-24.

## Files

| File | Purpose |
|---|---|
| `create-credentials.sh` | Creates namespace `redis` and Secret `redis-credentials` (random password, not in git) |
| `redis-pvc.yaml` | PVC `redis-longhorn-pvc`: Longhorn, 5Gi |
| `redis.yaml` | Headless Service `redis-server` and a one-replica StatefulSet (`mirror.gcr.io/redis:7.4`) |
| `portal.yaml` | RedisInsight, oauth2-proxy and the `redis-portal` LoadBalancer at `10.0.0.202` |

## Deploy

```bash
./create-credentials.sh
kubectl apply -f redis-pvc.yaml -f redis.yaml -f portal.yaml
```

The portal also needs a Keycloak client `redis-portal` (redirect `http://10.0.0.202/oauth2/callback`, PKCE S256) and
a Secret `oauth2-proxy` (`client-secret`, `cookie-secret`) in namespace `redis`, both created by hand. See
`../keycloak/README.md` and `../tensorfold/sso.yaml`, which uses the same pattern.

## How it works

- **Redis**: ClusterIP-only (headless), so only in-cluster apps reach it, at `redis-server.redis.svc:6379` with the
  password from `redis-credentials`. Append-only persistence, `maxmemory 400mb` with `noeviction`, 512Mi limit.
  Placed on a `homelab/stateful=true` node (the Longhorn volume follows it).
- **Portal**: `http://10.0.0.202` redirects to Keycloak. Only emails in ConfigMap `oauth2-proxy-allowed-emails` get in.
  RedisInsight's own Service is ClusterIP. Telemetry is off. Its settings live on a 1Gi Longhorn volume.
- First visit: *Add Redis database* with host `redis-server`, port `6379`, and the password:
  `kubectl -n redis get secret redis-credentials -o jsonpath='{.data.password}' | base64 -d`

## Known gaps

- No backups: Longhorn has no backup target (see `../longhorn/README.md`). Redis data and the Keycloak client are manual only.
- HTTP only on the LAN, like the other UIs. Keycloak is a single sign-in point for the portal (no fallback login).
- Not reachable from outside the cluster except through the portal; change `redis-server` to a LoadBalancer only if a LAN client needs it.
