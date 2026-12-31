---
title: "What changed"
description: "Changes that need something from you when you upgrade."
---

The version tells you whether you can upgrade without reading further:

| From 0.6.1 to | What it means |
|---|---|
| 0.6.2, the last number | Install it and run `pulumi up`. Nothing you wrote has to change, and you can go back to the previous version. It may bring new features |
| 0.7.0, the middle number | Read here first. Something has to change, or there is no way back without a backup |

`npm update` installs only the first kind. The rule holds from 0.6.1 on; earlier, new features raised the middle number too. `package-lock.json` keeps the exact version. All versions are [on npm](https://www.npmjs.com/package/@backfabric/pulumi-agent-network?activeTab=versions).

## 0.6.2

New: several model providers may [share one node](/docs/guides/joining/#several-models-on-one-machine), and so one `peerId`.

## 0.6.1

An agent keeps working when it gets a new Pod. Before, Kubernetes opened the agent's files to their group each time, and an agent that insists on private files, such as omp-a2a, refused to start. The update restarts every program once.

An agent that no longer starts needs its files closed again. omp-a2a does that itself from version 0.1.1 on; update the image in `network.ts` together with this package. Conversations are kept.

## 0.6.0

Nothing breaks in `network.ts`. New: agents, model providers and tools [outside the cluster](/docs/concepts/participants/#where-it-runs), with `peerId` instead of `runs`.

A program of your own that reads `network` may now meet an agent without `model`.

## 0.5.0

Nothing breaks. New: a command that makes [an invitation](/docs/guides/joining/) for a program outside the cluster.

## 0.4.0

**`mail service` and `mailbox` are gone.** Mail is a tool like any other. Describe it with `is: "tool"`, give it `canCall` for the agents it brings mail to, and give an agent that writes mail on its own the tool in `canCall`. Addresses and allowed senders become settings of the image. See [connectors](/docs/guides/connector/).

New: [tools](/docs/guides/tools/).

## 0.3.0

Nothing breaks. New: [models behind a URL](/docs/guides/models/). A provider without `api` allows what it did before.

## 0.2.0

**Your own `Entrance`:** `from` is now a list.

New: [your own PostgreSQL](/docs/guides/postgresql/) and [your own entrance](/docs/guides/entrance/).
