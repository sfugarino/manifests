#!/usr/bin/env bash
# Adds the OpenID auth domain OpenRAG needs to the LIVE OpenSearch security config. Safe to run twice.
# OpenRAG's own OpenSearch image does this at startup (its securityconfig/config.yml); the stock image doesn't, and
# without it Langflow's OpenSearch calls fail with 401 ("Connection error" in the chat). The backend signs the JWTs and
# publishes the keys at /.well-known/openid-configuration. The config lives in the .opendistro_security index on the
# data volume, so this only needs running again if that volume is wiped. See README.md.
set -euo pipefail
kubectl -n opensearch exec -i opensearch-cluster-master-0 -c opensearch -- sh -s <<'REMOTE'
set -e
cd /usr/share/opensearch
SA="plugins/opensearch-security/tools/securityadmin.sh -icl -nhnv -cacert config/root-ca.pem -cert config/kirk.pem -key config/kirk-key.pem"
rm -rf /tmp/cur; mkdir /tmp/cur
$SA -r -cd /tmp/cur >/dev/null 2>&1
rc=0
python3 - <<'PY' || rc=$?
import glob
p = glob.glob('/tmp/cur/config_*.yml')[0]
s = open(p).read()
if 'openid_auth_domain' in s:
    print('openid_auth_domain already present'); raise SystemExit(3)
block = '''      openid_auth_domain:
        description: "Authenticate via the OpenRAG backend's JWTs (added for OpenRAG)"
        http_enabled: true
        transport_enabled: false
        order: 1
        http_authenticator:
          type: "openid"
          challenge: false
          config:
            openid_connect_url: "http://openrag-openrag-backend.openrag.svc.cluster.local:8000/.well-known/openid-configuration"
            subject_key: "sub"
            jwt_header: "Authorization"
            roles_key: "roles"
        authentication_backend:
          type: "noop"
'''
k = '      clientcert_auth_domain:\n'
assert s.count(k) == 1, 'unexpected config layout'
open(p, 'w').write(s.replace(k, block + k))
PY
if [ $rc -eq 0 ]; then $SA -f "$(ls /tmp/cur/config_*.yml)" -t config 2>&1 | tail -3; fi
rm -rf /tmp/cur
REMOTE
