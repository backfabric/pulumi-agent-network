# pulumi-agent-network

[Pulumi](https://www.pulumi.com) modules for networks of AI agents. Describe in one TypeScript file who is on the network and who may call whom; the modules run it.

Status: early development. It has not run a complete network yet, and anything may change. Known gap: generated credentials are kept in the Pulumi state.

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
    runs: modelGateway,
    about: "Gives agents their models.",
  },
});
```

Calls that are not in the description are refused. A participant is one program, not a machine: each has its own identity and permissions. A misspelled name does not compile.

`runs` names the program behind a participant. It comes from a module or from a file of your own; the description does not change when you replace it.

## Modules

Take the ones you need.

| Import | What it gives |
|---|---|
| `pulumi-agent-network` | The words of the description, and the calls and permissions that follow from it |
| `…/participants` | Runs everyone in the description and applies their permissions |
| `…/agentmesh` | [Agent Mesh](https://github.com/google/agentmesh), which carries the calls and refuses the rest |
| `…/agent` | Runs an agent from any image that serves A2A and follows [a small contract](src/agent.ts); [omp-a2a](https://github.com/backfabric/omp-a2a) is one |
| `…/postgres` | A PostgreSQL cluster of three instances with a database per program. Agent Mesh needs a `Database`: this one or your own |
| `…/tailscale` | Lets programs outside the cluster join through a tailnet. Without an `Entrance`, only programs inside can |
| `…/kubernetes` | Building blocks for programs of your own: a closed namespace, and a Pod with a Mesh identity |

## Use it

```sh
npm install github:backfabric/pulumi-agent-network#v0.1.0
```

The [releases](https://github.com/backfabric/pulumi-agent-network/releases) list the versions and what changed. Before 1.0, a new middle number may break your code and a new last number should not. `package-lock.json` keeps the exact commit.

Keep your network in a repository of its own. [`example/`](example) is a complete one:

```text
network.ts       who is on the network
programs/        programs of your own
platform/        what the network runs on; one Pulumi project
participants/    the agents and the programs they use; another Pulumi project
```

There are two projects so that a change to an agent never touches the database or the Mesh controller. Run `pulumi up` in `platform/`, then in `participants/`. Each applies its own part of the Mesh policy and leaves the other's alone.

The modules run on K3s and rely on its `local-path` storage and default Service network. Settings of both stacks:

| Setting | Value |
|---|---|
| `cluster:context` | kubectl context to use; there is no default |

Settings of `platform`:

| Setting | Value |
|---|---|
| `cluster:version` | Kubernetes version of the cluster, such as `v1.35.10` |
| `cluster:apiServers` | list of CIDRs in which the API servers listen on port 6443 |
| `tailscaleOauth` (secret) | for `tailscale`: `{"client_id", "client_secret"}` of the Tailscale operator |

`postgres` needs three schedulable nodes. `tailscale` needs a tailnet whose policy defines `tag:k3s-tailnet-operator`, `tag:k3s-tailnet-proxy` and `tag:k3s-tailnet-service`.

## Develop

```sh
nix develop
npm ci
npm run check && npm test
npm run preview    # renders the example, without a cluster or secrets
```

What belongs in this repository: [AGENTS.md](AGENTS.md).

Licensed under the [Apache License 2.0](LICENSE).
