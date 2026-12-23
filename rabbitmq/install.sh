#!/bin/bash
# Installs the RabbitMQ Cluster Operator and a single-node broker.
set -euo pipefail
cd "$(dirname "$0")"
OPERATOR_VERSION=v2.23.3

kubectl apply -f "https://github.com/rabbitmq/cluster-operator/releases/download/${OPERATOR_VERSION}/cluster-operator.yml"
kubectl -n rabbitmq-system rollout status deploy/rabbitmq-cluster-operator --timeout=180s

# The broker is scheduled on nodes labelled rabbitmq=true (turing-two today).
kubectl get nodes -l rabbitmq=true -o name | grep -q . || { echo "no node has label rabbitmq=true"; exit 1; }

kubectl apply -f rabbitmqcluster.yaml -f service-nodeport.yaml -f ingress.yaml
kubectl -n rabbitmq-system wait rabbitmqcluster/rabbitmqcluster --for=condition=AllReplicasReady --timeout=600s

kubectl apply -f rabbitmq-servicemonitor.yaml -f rabbitmq-cluster-operator-podmonitor.yml
