---
title: "Quick start"
description: "From an empty repository to an agent that answers, on one node."
---

This sets up a network on a cluster with one node, with a PostgreSQL that you already have. It takes two Pulumi projects: the platform, and the participants that run on it.

## Before you start

- A K3s cluster that has [what the network needs](/docs/start/requirements/).
- A PostgreSQL that the cluster's Pods can reach, and [an admin user](/docs/guides/postgresql/#the-admin-user) for it.
- [Pulumi](https://www.pulumi.com/docs/install/) and Node.js 22.14 or later.
- An agent's image that follows [the contract](/docs/reference/agent-image/), and a model API.

## The platform

### 1. Copy the example

Keep your network in a repository of its own. The [example](https://github.com/backfabric/pulumi-agent-network/tree/main/example) is a complete one:

```text
network.ts            who is on the network
platform-existing/    the Mesh, on your PostgreSQL; one Pulumi project
platform/             the same, but it sets up PostgreSQL and Tailscale itself
participants/         the agents, models and tools; another Pulumi project
```

Copy it, keep one of the two platforms, and install the packages:

```sh
npm install
```

There are two projects so that a change to an agent never touches the database or the Mesh controller.

### 2. Store the admin's connection string

```sh
kubectl create namespace postgres
kubectl -n postgres create secret generic postgres-admin --from-file=url=/dev/stdin
```

Type `postgresql://USER:PASSWORD@HOST:PORT/DATABASE`, Enter and Ctrl-D. Then change `reachableAt` in `platform-existing/index.ts` to [where your server is](/docs/guides/postgresql/#where-it-is).

### 3. Run the platform

```sh
cd platform-existing
pulumi stack init main
pulumi config set cluster:context my-cluster
pulumi config set cluster:version v1.35.10
pulumi config set --path 'cluster:apiServers[0]' 192.0.2.10/32
pulumi up
```

[Stack settings](/docs/reference/settings/) explains the three values. When `pulumi up` ends, the controller and its routers are ready.

## The participants

### 4. Describe your network

In `network.ts`, put in the image of your agent and the address of your [model API](/docs/guides/models/). Remove what you do not have, such as the tool `weather`, also from `canCall`.

### 5. Run the participants

```sh
cd ../participants
pulumi stack init main
pulumi config set cluster:context my-cluster
pulumi up
```

If a model or a tool names a Secret, Pulumi waits for it. [Create it](/docs/guides/models/#the-key) in a second terminal.

## Call your agent

Programs in the network call the agent at `a2a://helper` if they list it in `canCall`. To call it from your own machine, let [it join from outside the cluster](/docs/guides/joining/).
