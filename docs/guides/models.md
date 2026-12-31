---
title: "Models"
description: "Give agents the models behind a URL: a server of your own or Claude."
---

A model provider gives agents the models behind a URL. `modelApi` runs it, whether the API is a server of your own or Claude:

```ts
gpu: {
  is: "model provider",
  runsOn: "cluster",
  api: "openai",
  runs: modelApi({
    url: "http://192.0.2.10:8000",
    reachableAt: { cidr: "192.0.2.10/32", port: 8000 },
  }),
  about: "Our models on a GPU server.",
},
claude: {
  is: "model provider",
  runsOn: "cluster",
  api: "anthropic",
  runs: modelApi({
    url: "https://api.anthropic.com",
    key: { secret: "claude", field: "token" },
  }),
  about: "Claude.",
},
```

## What callers may use

`api` says which paths callers may use, all with `POST`. Everything else is refused:

| `api` | Paths |
|---|---|
| left out | `/v1/chat/completions` |
| `"openai"` | `/v1/chat/completions`, `/v1/responses`, `/v1/embeddings` |
| `"anthropic"` | `/v1/messages`, `/v1/messages/count_tokens` |

It also works for a provider that you run with a program of your own. Agents get it as `AGENT_MODEL_API`.

## Where the API is

### Its address

`url` is the address without `/v1`.

### What the network opens

`reachableAt` is where the API is, as for [PostgreSQL](/docs/guides/postgresql/#where-it-is). Without it, the provider may reach public addresses on port 443.

## The key

`key` names a Secret in the provider's own namespace, which is called like the provider, with `-` for `_`.

### Create it

The first `pulumi up` creates the namespace and then waits up to ten minutes for the Secret. Create it in a second terminal; type the key, Enter and Ctrl-D:

```sh
kubectl -n claude create secret generic claude --from-file=token=/dev/stdin
```

The provider's Mesh node sends the key as `Authorization: Bearer` in place of what the caller sent there. Pulumi never reads it.

### Change it

The node reads the key when it starts, so restart it after a change:

```sh
kubectl -n claude rollout restart deployment/claude-mesh
```

## Claude

The key is an API key or a token of `claude setup-token`. The node passes the caller's other headers on as they are, and Anthropic accepts such a token only with the headers that Claude Code sends.

## Outside the cluster

`modelApi` needs an API that the cluster can reach. For a model on a machine that it cannot reach, such as one behind a home router, leave out `runs` and write the machine's `peerId`. [Its owner connects it](/docs/guides/joining/#offer-something-to-others).

## Costs

Nothing here limits what a model costs. Set a limit where you get the key.
