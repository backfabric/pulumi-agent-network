---
title: "Modules"
description: "What each import gives, and its parameters."
---

All of them come with one package:

```sh
npm install @backfabric/pulumi-agent-network
```

Take the ones you need. Whoever leaves one out gets nothing of it.

## The description

`@backfabric/pulumi-agent-network` has `describe` and the types of [the description](/docs/reference/network/), `calls(network)` with who calls whom, and `resourceName(name)`.

## What runs the network

### participants

`deployParticipants(network)` runs everyone in the description except clients, and applies their permissions. It returns what the programs return.

### agentmesh

`deployAgentMesh({ database, entrance })` runs [Agent Mesh](https://github.com/google/agentmesh): the controller and its routers. `database` comes from [existing-postgres](#existing-postgres) or [postgres](#postgres). Without `entrance`, only programs inside the cluster can join.

## The database

Agent Mesh needs one. Take it from either module.

### existing-postgres

`existingPostgres({ adminSecret, reachableAt })` returns an object with `database(id)`. [Guide](/docs/guides/postgresql/).

| Parameter | Type |
|---|---|
| `adminSecret` | `{ namespace, name }` |
| `reachableAt` | `{ namespace, podLabels, port }` or `{ cidr, port }` |

### postgres

`deployPostgres()` runs PostgreSQL on three nodes and returns `{ cluster, ca }`. `database(id, { ca, dependsOn })` gives a program a database there.

## The entrance

It lets programs outside the cluster join. Leave it out if there are none.

### existing-entrance

`existingEntrance({ host, allowFrom })`. [Guide](/docs/guides/entrance/).

| Parameter | Type |
|---|---|
| `host` | the DNS name under which programs outside reach the router |
| `allowFrom` | list of CIDRs |

### tailscale

`deployTailscale({ tailnet })` sets up an entrance through a tailnet, such as `"example.ts.net"`.

## What runs a participant

Each of these goes into `runs` in the description.

### agent

`a2aAgent(image)` runs an agent from an image that follows [the contract](/docs/reference/agent-image/).

### model-api

`modelApi({ url, key, reachableAt })`. [Guide](/docs/guides/models/).

| Parameter | Type | Default |
|---|---|---|
| `url` | string, without `/v1` | |
| `key` | `{ secret, field }` | no key |
| `reachableAt` | `{ namespace, podLabels, port }` or `{ cidr, port }` | public addresses on port 443 |

### mcp-server

`mcpServer({ image, port, path, env, secretEnv, access })`. [Guide](/docs/guides/tools/).

| Parameter | Type | Default |
|---|---|---|
| `image` | string | |
| `port` | number | |
| `path` | string | `"/mcp"` |
| `env` | names and values | none |
| `secretEnv` | names and `{ secret, field }` | none |
| `access` | `"internet"`, `{ namespace, podLabels, port }` or `{ cidr, port }` | only the Mesh |

## Building blocks

### kubernetes

What you need for [a program of your own](/docs/guides/own-program/): `closedNamespace`, `meshDeployment`, `networkPolicy`, `reach`, `internet`, `mesh`, `restricted` and others.

## The command

`npx @backfabric/pulumi-agent-network invite NAME --context CONTEXT` prints an invitation with which one program can [join from outside the cluster](/docs/guides/joining/). `CONTEXT` is the kubectl context of the cluster.
