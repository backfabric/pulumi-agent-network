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
| `"client"` | Only calls others, from outside the cluster | nobody calls it |

Names use lowercase letters, digits and `_`. In addresses and in Kubernetes, `_` becomes `-`.

## The description and the programs

The description says what a participant is and whom it may call. `runs` names the program behind it, from one of the modules or [a file of your own](/docs/guides/own-program/). The description does not change when you replace the program.

## An agent speaks only A2A

An agent takes messages over [Agent2Agent](https://a2a-protocol.org) and knows no other way in. It does not know about mail, chats or web hooks.

What brings messages in from outside is a [connector](/docs/guides/connector/): a tool that may call the agent. Today it is mail, tomorrow it is a chat, and neither the agent nor the network changes.

What the agent uses, it calls as a tool. The library runs any MCP server and knows none of them in particular.
