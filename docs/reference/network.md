---
title: "network.ts"
description: "Every field of the description."
---

`describe` takes an object with one entry per participant and checks the names in it.

```ts
import { describe } from "@backfabric/pulumi-agent-network";

export const network = describe({ /* … */ });
```

## All participants

| Field | Type | Meaning |
|---|---|---|
| `is` | see below | What it is |
| `about` | string | A sentence for people, and for others on the network that look for it |
| `runsOn` | string | `"cluster"`, or the name of the one machine of the cluster to run on. For a client, the machine it runs on, for the reader only |
| `canCall` | list of names | Whom it may call, besides its model provider |

A name starts with a letter and has at most 45 lowercase letters, digits and `_`.

## Kinds of participants

### `is: "agent"`

| Field | Type | Meaning |
|---|---|---|
| `runsOn` | `"cluster"` | An agent runs on any suitable machine |
| `runs` | program | For example [`a2aAgent(image)`](/docs/reference/modules/#agent) |
| `model` | `{ from, name }` | The model provider, and the name of the model there |

### `is: "model provider"`

| Field | Type | Meaning |
|---|---|---|
| `runs` | program | For example [`modelApi({ … })`](/docs/reference/modules/#model-api) |
| `api` | `"openai"` or `"anthropic"`, optional | [What callers may use](/docs/guides/models/#what-callers-may-use) |

### `is: "tool"`

| Field | Type | Meaning |
|---|---|---|
| `runs` | program | For example [`mcpServer({ … })`](/docs/reference/modules/#mcp-server) |

### `is: "client"`

| Field | Type | Meaning |
|---|---|---|
| `peerId` | string | Its Mesh peer ID, [printed when it joins](/docs/guides/laptop/#give-it-permissions). A public key, not a secret. Every client needs its own |

## Mistakes

A name in `canCall` or `model` that does not exist fails to compile. `pulumi up` stops before it changes anything when a client is to be called, when `model.from` is not a model provider, or when two clients share a `peerId`.
