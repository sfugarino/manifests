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
- First visit: *Add Redis database* with host `redis-server` (not the pre-filled `localhost`, which is the RedisInsight pod
  itself), port `6379`, username `default` or empty, TLS **off**, and the password:
  `kubectl -n redis get secret redis-credentials -o jsonpath='{.data.password}' | base64 -d`
  Or give the Connection URL field `redis://default:<password>@redis-server:6379` (`redis://`, not `rediss://`).
  The saved connection, password included, is stored unencrypted on RedisInsight's volume (the image has no system
  keyring); set `RI_ENCRYPTION_KEY` from a Secret to encrypt it.
- The portal's address is `10.0.0.202`, not `10.0.0.237`: the router answers for `.237` (see `../metallb/README.md`).

## Troubleshooting

- **`ERR_TOO_MANY_REDIRECTS` from `10.0.0.236` after signing in:** stale cookies in the browser (Keycloak's cookies are shared
  by every app on that host, and Keycloak logs `expired_code`). A private window works; then clear cookies for `10.0.0.236`
  and `10.0.0.202`.
- **"Server closed the connection" or "ECONNREFUSED 127.0.0.1" in RedisInsight:** a wrong host (`localhost`) or TLS ticked on
  the connection. Logs: `kubectl -n redis exec deploy/redisinsight -- sh -c 'tail /data/logs/*errors*'`.

## Backup

Manual only. Take a snapshot and copy the data directory, and RedisInsight's settings (they hold the saved password,
so keep the copy private):

```bash
kubectl -n redis exec redis-server-0 -- redis-cli save    # REDISCLI_AUTH is already set in the pod
kubectl -n redis exec redis-server-0 -- tar -C /data -cf - . > redis-data.tar
kubectl -n redis exec deploy/redisinsight -- tar -C /data -cf - redisinsight.db > redisinsight-settings.tar
```

Restore by extracting `redis-data.tar` into `/data` while the pod is stopped. Not tested.

## Known gaps

- No backups: Longhorn has no backup target (see `../longhorn/README.md`). Redis data and the Keycloak client are manual only.
- HTTP only on the LAN, like the other UIs. Keycloak is a single sign-in point for the portal (no fallback login).
- Not reachable from outside the cluster except through the portal; change `redis-server` to a LoadBalancer only if a LAN client needs it.
