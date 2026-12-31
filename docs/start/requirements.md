---
title: "What the cluster needs"
description: "K3s, storage and one setting for the cluster's signing keys."
---

- K3s with Kubernetes 1.34 or later, its `local-path` storage and its default Service network.
- One node. `postgres` needs three schedulable nodes and `tailscale` needs two.
- For `tailscale`, a tailnet whose policy defines `tag:k3s-tailnet-operator`, `tag:k3s-tailnet-proxy` and `tag:k3s-tailnet-service`.
- Anonymous access to the cluster's public signing keys, and to nothing else.

## Access to the signing keys

The last requirement is a setting of K3s. The Mesh controller checks who joins against the cluster's public signing keys. It reads them without logging in, which K3s refuses by default. Allow it for these two addresses with this file on every K3s server:

```yaml
