# pulumi-agent-network

[Pulumi](https://www.pulumi.com) modules for networks of AI agents. Describe in one TypeScript file who is on the network and who may call whom; the modules run it.

**[Documentation](https://backfabric.dev/docs/)** · [Quick start](https://backfabric.dev/docs/start/quick-start/) · [What changed](https://backfabric.dev/docs/upgrading/)

Status: early development. Anything may change before version 1.0.

```ts
export const network = describe({
  helper: {
    is: "agent",
    runsOn: "cluster",
    runs: a2aAgent("registry.example.org/agent:1.0.0"),
    about: "Answers the team's questions.",
    model: { from: "models", name: "example/model" },
  },
  alice_laptop: {
    is: "client",
    runsOn: "Alice's laptop",
    about: "The coding agent Alice uses.",
    peerId: "…",
    canCall: ["helper"],
  },
  models: {
    is: "model provider",
    runsOn: "cluster",
    api: "openai",
    runs: modelApi({
      url: "http://192.0.2.10:8000",
      reachableAt: { cidr: "192.0.2.10/32", port: 8000 },
    }),
    about: "Our models on a GPU server.",
  },
});
```

Calls that are not in the description are refused. A participant is one program, not a machine: each has its own identity and permissions. A misspelled name does not compile.

`runs` names the program behind a participant, from a module or from a file of your own, and `pulumi up` runs it in the cluster. An agent, a model provider or a tool that runs elsewhere has a `peerId` instead, as the client above. Others call both in the same way.

## Install

```sh
npm install @backfabric/pulumi-agent-network
```

[`example/`](example) is a complete network, and the [quick start](https://backfabric.dev/docs/start/quick-start/) runs it. One node is enough when you bring your own [PostgreSQL](https://backfabric.dev/docs/guides/postgresql/) and [entrance](https://backfabric.dev/docs/guides/entrance/). You can also bring your [models](https://backfabric.dev/docs/guides/models/) and [tools](https://backfabric.dev/docs/guides/tools/).

The documentation is written in [`docs/`](docs) and comes with the package, so `node_modules` has the pages of the version you use.

## Develop

```sh
nix develop
npm ci
npm run check && npm test
npm run preview    # renders the example, without a cluster or secrets
```

What belongs in this repository: [AGENTS.md](AGENTS.md).

Licensed under the [Apache License 2.0](LICENSE).
