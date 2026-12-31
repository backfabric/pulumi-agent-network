---
title: "Overview"
description: "Run a network of AI agents on your own cluster, described in one TypeScript file."
---

`pulumi-agent-network` runs a network of AI agents on a Kubernetes cluster of your own. You describe in one TypeScript file who is on the network and who may call whom. [Pulumi](https://www.pulumi.com) modules run it and refuse every other call.

```ts
export const network = describe({
  helper: {
    is: "agent",
    runsOn: "cluster",
    runs: a2aAgent("registry.example.org/agent:1.0.0"),
    about: "Answers the team's questions.",
    model: { from: "models", name: "example/model" },
    canCall: ["weather"],
  },
  // models, weather, …
});
```

A misspelled name does not compile, and a call that is not in the description does not get through.

## Where to go

- **New here?** Set up a network with the [quick start](/docs/start/quick-start/).
- **Want to know how it works?** Read about [participants](/docs/concepts/participants/) and [permissions](/docs/concepts/permissions/).
- **Have something to connect?** Bring your own [PostgreSQL](/docs/guides/postgresql/), [entrance](/docs/guides/entrance/), [models](/docs/guides/models/) or [tools](/docs/guides/tools/).
- **Looking for a setting?** The reference covers [network.ts](/docs/reference/network/), the [modules](/docs/reference/modules/) and the [stack settings](/docs/reference/settings/).

## Status

This is early software. Anything may change before version 1.0; [what changed](/docs/upgrading/) lists what breaks. Generated passwords are kept, encrypted, in the Pulumi state.
