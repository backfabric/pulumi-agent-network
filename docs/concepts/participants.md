---
title: "Participants"
description: "Agents, model providers, tools and clients, and what each of them does."
---

Everyone on the network is a participant: one program with an identity and permissions of its own. A participant is not a machine. Two programs on one laptop are two participants.

| `is` | What it does | Others call it at |
|---|---|---|
| `"agent"` | Takes messages and tasks from others | `a2a://NAME` |
| `"model provider"` | Gives agents their models | `inference://NAME` |
| `"tool"` | Offers tools as an MCP server | `mcp://NAME` |
| `"client"` | Only calls others | nobody calls it |

Names use lowercase letters, digits and `_`. In addresses and in Kubernetes, `_` becomes `-`.

## Where it runs

What a participant is and where it runs are two separate things. An agent, a model provider or a tool may run in the cluster or anywhere else:

```ts
weather: {
  is: "tool",
  runsOn: "cluster",
  runs: mcpServer({ image: "registry.example.org/weather:1.0.0", port: 8000 }),
  about: "Tells the weather.",
},
office_files: {
  is: "tool",
  runsOn: "Office server",
  peerId: "12D3KooW…",
  about: "Finds and reads the files of the office.",
},
helper: {
  is: "agent",
  // …
  canCall: ["weather", "office_files"],
},
```

- **`runs`**: `pulumi up` runs it in the cluster. `runs` names the program, from one of the modules or [a file of your own](/docs/guides/own-program/).
- **`peerId`**: its owner runs it, on a server, a laptop or in another cluster. The network only knows its public key. It [joins with an invitation](/docs/guides/joining/).

Others call both in the same way, with the same permissions. When a tool moves into the cluster, only its own entry changes. A client always has a `peerId`.

## An agent speaks only A2A

An agent takes messages over [Agent2Agent](https://a2a-protocol.org) and knows no other way in. It does not know about mail, chats or web hooks.

What brings messages in from outside is a [connector](/docs/guides/connector/): a tool that may call the agent. Today it is mail, tomorrow it is a chat, and neither the agent nor the network changes.

What the agent uses, it calls as a tool. The library runs any MCP server and knows none of them in particular.
