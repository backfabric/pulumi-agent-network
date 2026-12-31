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
| `runs` | program | What runs it in the cluster |
| `peerId` | string | Instead of `runs`, for a participant [outside the cluster](/docs/concepts/participants/#where-it-runs): its Mesh peer ID, [printed when it joins](/docs/guides/joining/#join). A public key, not a secret. Every participant needs its own, except [model providers on one machine](/docs/guides/joining/#several-models-on-one-machine) |
| `runsOn` | string | With `runs`: `"cluster"`, or the name of the one machine of the cluster to run on. With `peerId`: where it runs, for the reader only |
| `canCall` | list of names | Whom it may call, besides its model provider |

A name starts with a letter and has at most 45 lowercase letters, digits and `_`.

## Kinds of participants

### `is: "agent"`

| Field | Type | Meaning |
|---|---|---|
| `runsOn` | `"cluster"` | With `runs`, an agent runs on any suitable machine |
| `runs` | program | For example [`a2aAgent(image)`](/docs/reference/modules/#agent) |
| `model` | `{ from, name }` | The model provider, and the name of the model there. With `peerId` it may be left out, when the agent brings its own model |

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

Only calls others. It always has a `peerId`.

## Mistakes

A name in `canCall` or `model` that does not exist fails to compile, and so does a participant with both `runs` and `peerId`. `pulumi up` stops before it changes anything when a client is to be called, when `model.from` is not a model provider, or when participants share a `peerId` that may not.
