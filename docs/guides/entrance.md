---
title: "Your own entrance"
description: "Let programs outside the cluster join through a VPN or a load balancer."
---

Without an entrance, only programs inside the cluster can join. With one, a second router is there for the others.

```ts
deployAgentMesh({
  database,
  entrance: existingEntrance({ host: "mesh.example.com", allowFrom: ["192.0.2.0/24"] }),
});
```

This runs a second router for programs outside the cluster and announces it as `/dns4/mesh.example.com/tcp/4501`. How connections get there is up to you: a VPN, a load balancer or something else. Have it pass them on to these ClusterIP Services in the namespace `agentmesh`, whose names do not change:

| Service | Port | What it is |
|---|---|---|
| `agentmesh` | 8080 | The controller's HTTP API, without TLS |
| `agentmesh-router-external` | 4501 | The router, reached at `host` |

`allowFrom` lists the CIDRs that may reach both ports. NetworkPolicies see the address a connection has when it arrives at the Pod: behind a proxy or a load balancer that translates addresses, that is the proxy's address, not the client's.

## Tailscale

`…/tailscale` sets up an entrance through a tailnet itself. It needs two nodes.

```ts
deployAgentMesh({ database, entrance: deployTailscale({ tailnet: "example.ts.net" }) });
```
