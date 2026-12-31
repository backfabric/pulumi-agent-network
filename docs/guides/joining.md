---
title: "Join from outside the cluster"
description: "How a laptop or a server outside the cluster joins the network: an invitation first, permissions second."
---

A program outside the cluster joins in two steps:

1. **It joins with an invitation**, which the administrator makes for it. The invitation works once, within 24 hours. The program is then on the network and may call nobody.
2. **The administrator gives it permissions**, by writing its public key into `network.ts`.

After that it uses its own key, and the invitation is worthless.

| | Participant | Administrator |
|---|---|---|
| 1 | asks to join | makes sure who is asking, and [sends an invitation](#make-an-invitation) |
| 2 | [joins](#join), and sends back its `PeerID` | [writes it into `network.ts`](#give-permissions) and runs `pulumi up` |
| 3 | [calls others](#use-the-network) | |

The network needs [an entrance](/docs/guides/entrance/). A program outside the cluster can only call others; what others call has to run in the cluster.

## Step 1: join

### Make an invitation

The administrator does this in the repository of the network. It needs `kubectl` with access to the cluster:

```sh
npx @backfabric/pulumi-agent-network invite alice_laptop --context my-cluster
```

It prints the invitation. Make one for each program, and send it over a channel that only the participant reads, together with the address of the network. The name is a note for the administrator.

### Join

The participant needs [`agentmesh-node`](https://github.com/google/agentmesh/releases), version 0.4.0, and the invitation in the file `invitation`:

```sh
agentmesh-node join http://mesh.example.com:8080 --insecure-control-plane --router-connect-timeout 30s --bootstrap-token-path invitation
rm invitation
agentmesh-node run --control-plane http://mesh.example.com:8080 --insecure-control-plane --router-connect-timeout 30s
```

`join` creates the key. Its private part never leaves the machine. `run` connects, prints the `PeerID` and has to keep running. The `PeerID` is the public part and not a secret. The participant sends it to the administrator.

The timeout is for macOS, which takes five seconds to give up on names inside the cluster. `--insecure-control-plane` accepts HTTP without TLS. Use it only where the entrance itself protects the connection, as a VPN does.

## Step 2: permissions

### Give permissions

The administrator describes the program in `network.ts`:

```ts
alice_laptop: {
  is: "client",
  runsOn: "Alice's laptop",
  about: "The coding agent Alice uses.",
  peerId: "12D3KooW…",
  canCall: ["helper", "weather"],
},
```

Take the `PeerID` from the participant and from nowhere else: whoever has its private part gets these permissions. Then run `pulumi up` in `participants/`. The permissions reach the running node by themselves, within 90 seconds.

### Use the network

Programs that speak MCP reach every tool of the participant through its node. For Claude Code:

```sh
claude mcp add --transport stdio agentmesh -- agentmesh-node mcp-stdio
```

## Good to know

### Why an invitation and a key

They answer different questions. The invitation says that somebody was invited. The key says that it is the same program every time. Permissions belong to the key, so an invitation alone gives access to nothing.

### An invitation in the wrong hands

Whoever uses it first is on the network, without permissions. The participant is then refused with `Bootstrap token max usages exceeded` and should tell the administrator, who makes a new one. Do not write a `PeerID` into `network.ts` that did not come from the participant.

### Taking permissions away

Remove the program from `network.ts` and run `pulumi up`. It may then call nobody.

### Joining again

A node that was away for more than 30 days needs a new invitation. It keeps its key, so `network.ts` stays as it is. After `agentmesh-node reset --all`, or on a new machine, the key is a new one too.
