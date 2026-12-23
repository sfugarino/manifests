#!/usr/bin/env bash

curl -XGET https://192.168.1.117:9200 -u "admin:$OPENSEARCH_PASSWORD" --insecure
