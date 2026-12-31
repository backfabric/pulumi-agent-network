---
title: "Join from outside the cluster"
description: "How a laptop, a server or an agent outside the cluster joins the network: an invitation first, permissions second."
---

A program outside the cluster joins in two steps:

1. **It joins with an invitation**, which the administrator makes for it. The invitation works once, within 24 hours. The program is then on the network and may call nobody.
2. **The administrator gives it permissions**, by writing its public key into `network.ts`.

After that it uses its own key, and the invitation is worthless.

| | Participant | Administrator |
|---|---|---|
| 1 | asks to join | makes sure who is asking, and [sends an invitation](#make-an-invitation) |
| 2 | [joins](#join), and sends back its `PeerID` | [writes it into `network.ts`](#give-permissions) and runs `pulumi up` |
| 3 | [calls others](#call-others), or [is called](#offer-something-to-others) | |

It can be anything: a coding agent on a laptop, a tool in the office, a model on a GPU server, somebody else's agent. The network needs [an entrance](/docs/guides/entrance/). The participant needs none: its node connects to the network, also from behind a home router.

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

The administrator describes the program in `network.ts`. One that only calls others is a client:

```ts
alice_laptop: {
  is: "client",
  runsOn: "Alice's laptop",
  about: "The coding agent Alice uses.",
  peerId: "12D3KooW…",
  canCall: ["helper", "weather"],
},
```

One that others call says what it is, and they list it in `canCall` like any other:

```ts
office_files: {
  is: "tool",
  runsOn: "Office server",
  about: "Finds and reads the files of the office.",
  peerId: "12D3KooW…",
},
```

Take the `PeerID` from the participant and from nowhere else: whoever has its private part gets these permissions. Then run `pulumi up` in `participants/`. The permissions reach the running node by themselves, within 90 seconds.

## Use the network

### Call others

Programs that speak MCP reach every tool of the participant through its node. For Claude Code:

```sh
claude mcp add --transport stdio agentmesh -- agentmesh-node mcp-stdio
```

### Offer something to others

An agent, a model provider or a tool tells its node what it offers, in the file `agentmesh-node.yaml`:

```yaml
version: "v1alpha1"
services:
  - type: mcp
    name: office-files
    description: "Finds and reads the files of the office."
    target_url: "http://127.0.0.1:8000/mcp"
```

Start `run` with `--config agentmesh-node.yaml`, and restart it after a change to the file.

| In `network.ts` | `type` | `target_url` |
|---|---|---|
| `"tool"` | `mcp` | where the MCP server answers |
| `"model provider"` | `inference` | the address of the API, without `/v1` |
| `"agent"` | `a2a` | the address of the A2A server |

- `name` is the participant's name in `network.ts`, with `-` for `_`. The node may publish nothing else.
- The program can listen on `127.0.0.1` only. The network reaches it through the node.
- If the program asks for a token, put it into a file and name the file in `target_auth_path`. The node sends it, and callers never see it.

### Several models on one machine

A machine that serves several models needs only one node. Describe a model provider for each and give them the same `peerId`:

```ts
glm: { is: "model provider", runsOn: "GPU server", api: "openai", peerId: "12D3KooW…", about: "GLM." },
gpt_oss: { is: "model provider", runsOn: "GPU server", api: "openai", peerId: "12D3KooW…", about: "GPT-OSS." },
```

The node lists both, under `glm` and `gpt-oss`, in its `services`. Permissions stay separate: who may use one may not use the other.

This works only for model providers without `canCall`. Whoever calls others needs a `peerId` of its own, because permissions to call belong to the node.

### More settings

Agent Mesh describes [all settings of the node](https://github.com/google/agentmesh/blob/v0.4.0/site/content/docs/reference/node-config.md).

## Good to know

### Why an invitation and a key

They answer different questions. The invitation says that somebody was invited. The key says that it is the same program every time. Permissions belong to the key, so an invitation alone gives access to nothing.

### An invitation in the wrong hands

Whoever uses it first is on the network, without permissions. The participant is then refused with `Bootstrap token max usages exceeded` and should tell the administrator, who makes a new one. Do not write a `PeerID` into `network.ts` that did not come from the participant.

### Taking permissions away

Remove the program from `network.ts` and run `pulumi up`. It may then call nobody.

### Joining again

A node that was away for more than 30 days needs a new invitation. It keeps its key, so `network.ts` stays as it is. After `agentmesh-node reset --all`, or on a new machine, the key is a new one too.
