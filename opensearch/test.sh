#!/usr/bin/env bash
# Cluster health from inside the pod (the Service is ClusterIP only; the certificate is the chart's demo one).
kubectl -n opensearch exec opensearch-cluster-master-0 -c opensearch -- \
  sh -c 'curl -sk -u "admin:$OPENSEARCH_INITIAL_ADMIN_PASSWORD" "https://localhost:9200/_cluster/health?pretty"'
