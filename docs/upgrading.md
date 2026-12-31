---
title: "What changed"
description: "Changes that need something from you when you upgrade."
---

Before 1.0, a new middle number may break your code and a new last number should not. `package-lock.json` keeps the exact version. All versions are [on npm](https://www.npmjs.com/package/@backfabric/pulumi-agent-network?activeTab=versions).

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
