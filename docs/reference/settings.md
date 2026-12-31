---
title: "Stack settings"
description: "What to set with pulumi config."
---

The modules read the cluster from the settings of the stack.

## Both projects

| Setting | Value |
|---|---|
| `cluster:context` | The kubectl context to use. There is no default, so that nothing goes to the wrong cluster |

## The platform

| Setting | Value |
|---|---|
| `cluster:version` | Kubernetes version of the cluster, such as `v1.35.10` |
| `cluster:apiServers` | List of CIDRs in which the API servers listen on port 6443 |
| `tailscaleOauth` (secret) | Only for `tailscale`: `{"client_id", "client_secret"}` of the Tailscale operator |

These commands show the first two:

```sh
kubectl get nodes -o wide      # VERSION without +k3s1, and INTERNAL-IP of the servers
pulumi config set cluster:version v1.35.10
pulumi config set --path 'cluster:apiServers[0]' 192.0.2.10/32
```

## Only rendering

With `cluster:renderTo`, Pulumi writes the manifests into that directory and needs no cluster. Values of Secrets that already exist are replaced by an example.
