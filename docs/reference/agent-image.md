---
title: "The image of an agent"
description: "What a2aAgent expects from an image, and what it gives it."
---

`a2aAgent(image)` runs any image that follows this contract. [omp-a2a](https://github.com/backfabric/omp-a2a) is one.

## What it does

### Two steps

| Argument | When | What it does |
|---|---|---|
| `prepare` | first, once | Writes two files to `/run/agent`: `a2a-token`, with which the agent accepts calls, and `mesh-api-token`, with which it will call the Mesh |
| `run` | then | Serves A2A at `127.0.0.1:8081` |

## What it finds

### Variables

| Variable | Value |
|---|---|
| `AGENT_NAME` | Its name on the network |
| `AGENT_ABOUT` | `about` from the description |
| `AGENT_MODEL` | The name of the model |
| `AGENT_MODEL_FROM` | The name of the model provider |
| `AGENT_MODEL_API` | `openai` or `anthropic` |
| `AGENT_TOOLS` | The tools it may call, separated by commas. `weather` is `mcp://weather` |

### The Mesh

It calls the Mesh at `127.0.0.1:8080` with `mesh-api-token`, or at the Unix socket `/mesh-run/node.sock`, where it also finds other participants.

### Where it may write

`/data` is its disk and survives restarts, with the permissions of its files. `/tmp` is writable and does not. The rest is read-only. The user is 65532.

The agent reaches the Mesh and nothing else.
