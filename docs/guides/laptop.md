---
title: "A laptop as a client"
description: "Join from outside the cluster and use agents and tools there, for example from Claude Code."
---

A program outside the cluster joins through [an entrance](/docs/guides/entrance/) with a token that works once. An operator of the cluster makes it.

## Make a token

```sh
kubectl -n agentmesh port-forward service/agentmesh 8080 &
admin=$(kubectl -n agentmesh get secret agentmesh-admin -o jsonpath='{.data.token}' | base64 -d)
curl -H "Authorization: Bearer $admin" -H 'Content-Type: application/json' \
  -d '{"role": "mesh:role:node"}' http://127.0.0.1:8080/admin/bootstrap-tokens
```

## Join

On the laptop, with [`agentmesh-node`](https://github.com/google/agentmesh/releases) and the token in the file `token`:

```sh
agentmesh-node join http://mesh.example.com:8080 --insecure-control-plane --router-connect-timeout 30s --bootstrap-token-path token
agentmesh-node run --control-plane http://mesh.example.com:8080 --insecure-control-plane --router-connect-timeout 30s
```

The timeout is for macOS, which takes five seconds to give up on names inside the cluster. `--insecure-control-plane` accepts HTTP without TLS. Use it only where the entrance itself protects the connection, as a VPN does.

## Give it permissions

`run` prints the `PeerID`. Write it into `network.ts` as `peerId` of the client, with the tools in `canCall`, and run `pulumi up` in `participants/`. The node gets its new rights by itself; the first search for a tool can take up to a minute.

## Use the tools

Programs that speak MCP reach every tool of the client through its node. For Claude Code:

```sh
claude mcp add --transport stdio agentmesh -- agentmesh-node mcp-stdio
```
