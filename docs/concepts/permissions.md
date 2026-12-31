---
title: "Permissions"
description: "How canCall becomes the policy that every call is checked against."
---

Calls that are not in the description are refused. `canCall` is the only place that grants one, besides an agent's own `model`.

```ts
alice_laptop: { is: "client", canCall: ["helper"], /* … */ },
helper: { is: "agent", canCall: ["weather"], model: { from: "models", /* … */ }, /* … */ },
```

Alice's laptop may call the helper. It may not call the weather tool or the models, although the helper may. Permissions do not pass from one caller to the next.

## What a caller may do

| It may call | It gets |
|---|---|
| An agent | everything the agent offers over A2A |
| A model provider | `POST` to the paths that follow from [`api`](/docs/guides/models/#what-callers-may-use) |
| A tool | everything the tool offers |

A search for models and tools lists only what the caller may use. This keeps the list short; it does not keep names secret. Whoever knows an exact name can look up its address, and is refused when it calls.

## How it is enforced

### Who checks a call

[Agent Mesh](https://github.com/google/agentmesh) carries the calls. Beside every participant runs a Mesh node, which proves who the participant is and checks each incoming call against the policy. The policy is made from the description on every `pulumi up`.

In the cluster, a participant proves its identity with its Kubernetes ServiceAccount. A participant outside has a key of its own, whose public part is `peerId` in the description. It [joins with an invitation](/docs/guides/joining/), which gives no permissions.

### What the network closes

Every participant in the cluster runs in a namespace of its own that denies all traffic except DNS, the Mesh and what the description opens. Its Pods run under the PodSecurity level `restricted`. So a program that is taken over reaches no more than it could before. What a participant outside the cluster reaches on its own machine is up to its owner; the network only checks its calls.
