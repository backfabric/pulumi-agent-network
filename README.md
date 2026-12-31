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

`runs` names the program behind a participant. It comes from a module or from a file of your own; the description does not change when you replace it.

## Modules

Take the ones you need.

| Import | What it gives |
|---|---|
| `pulumi-agent-network` | The words of the description, and the calls and permissions that follow from it |
| `…/participants` | Runs everyone in the description and applies their permissions |
| `…/agentmesh` | [Agent Mesh](https://github.com/google/agentmesh), which carries the calls and refuses the rest |
| `…/agent` | Runs an agent from any image that serves A2A and follows [a small contract](src/agent.ts); [omp-a2a](https://github.com/backfabric/omp-a2a) is one |
| `…/model-api` | Gives agents [the models behind a URL](#models), such as a server of your own or Claude |
| `…/existing-postgres` | A database per program on [a PostgreSQL that you already have](#your-own-postgresql). Agent Mesh needs a `Database`: from here or from `…/postgres` |
| `…/postgres` | A PostgreSQL cluster of three instances with a database per program |
| `…/existing-entrance` | Lets programs outside the cluster join through [a VPN or load balancer that you already have](#your-own-entrance). Without an `Entrance`, only programs inside can |
| `…/tailscale` | The same through a tailnet, which it sets up |
| `…/kubernetes` | Building blocks for programs of your own: a closed namespace, and a Pod with a Mesh identity |

## Use it

```sh
npm install @backfabric/pulumi-agent-network
```

The [versions](https://www.npmjs.com/package/@backfabric/pulumi-agent-network?activeTab=versions) are on npm. Before 1.0, a new middle number may break your code and a new last number should not. `package-lock.json` keeps the exact version.

Keep your network in a repository of its own. [`example/`](example) is a complete one:

```text
network.ts       who is on the network
platform/        what the network runs on; one Pulumi project
participants/    the agents and the programs they use; another Pulumi project
```

[`platform-existing/`](example/platform-existing/index.ts) can take the place of `platform/`: it uses a PostgreSQL and an entrance that you already have, and one node is enough for it.

There are two projects so that a change to an agent never touches the database or the Mesh controller. Run `pulumi up` in the platform's directory, then in `participants/`. Each applies its own part of the Mesh policy and leaves the other's alone.

Settings of both stacks:

| Setting | Value |
|---|---|
| `cluster:context` | kubectl context to use; there is no default |

Settings of the platform:

| Setting | Value |
|---|---|
| `cluster:version` | Kubernetes version of the cluster, such as `v1.35.10` |
| `cluster:apiServers` | list of CIDRs in which the API servers listen on port 6443 |
| `tailscaleOauth` (secret) | for `tailscale`: `{"client_id", "client_secret"}` of the Tailscale operator |

### What the cluster needs

- K3s with Kubernetes 1.34 or later, its `local-path` storage and its default Service network.
- One node. `postgres` needs three schedulable nodes and `tailscale` needs two.
- For `tailscale`, a tailnet whose policy defines `tag:k3s-tailnet-operator`, `tag:k3s-tailnet-proxy` and `tag:k3s-tailnet-service`.
- Anonymous access to the cluster's public signing keys, and to nothing else.

The last one is a setting of K3s. The Mesh controller checks who joins against the cluster's public signing keys. It reads them without logging in, which K3s refuses by default. Allow it for these two addresses with this file on every K3s server:

```yaml
# /etc/rancher/k3s/authentication.yaml
apiVersion: apiserver.config.k8s.io/v1
kind: AuthenticationConfiguration
anonymous:
  enabled: true
  conditions:
    - path: /.well-known/openid-configuration
    - path: /openid/v1/jwks
```

```yaml
# /etc/rancher/k3s/config.yaml
kube-apiserver-arg:
  - authentication-config=/etc/rancher/k3s/authentication.yaml
```

Restart K3s afterwards. The keys can only check identities, not create them. Do not use `anonymous-auth=true` instead: it lets anonymous requests through to every address and leaves the rest to RBAC.

### Your own PostgreSQL

```ts
const postgres = existingPostgres({
  adminSecret: { namespace: "postgres", name: "postgres-admin" },
  reachableAt: { namespace: "postgres", podLabels: { app: "postgres" }, port: 5432 },
});
deployAgentMesh({ database: postgres.database("agentmesh") });
```

The server may run in the cluster, on the host or in a cloud. `postgres.database(id)` gives one program a login and a database of its own, created by a Job inside the cluster. The program gets a Secret with its connection string in `dsn`, never the admin's.

**The admin user** needs `CREATEDB` and `CREATEROLE`, not superuser rights:

```sql
CREATE ROLE network_admin LOGIN CREATEDB CREATEROLE PASSWORD '…';
```

**`adminSecret`** exists before `pulumi up`, which must be allowed to read it:

| Key | Value |
|---|---|
| `url` | `postgresql://USER:PASSWORD@HOST:PORT/DATABASE`, with special characters percent-encoded. The cluster's Pods must be able to reach HOST; programs get the same one |
| `ca.crt` | Optional: the CA that signed the server's certificate. With it, every connection uses `sslmode=verify-full`; without it, the `sslmode` of `url` |

The Job runs in the namespace of this Secret. Pulumi reads the Secret to learn the server's address, so its values are also in the Pulumi state, encrypted.

**`reachableAt`** is where NetworkPolicies let traffic out to: the labels of the server's Pods, or `{ cidr, port }` for a server elsewhere. `port` is the one the server itself listens on, even if a Service in front of it has another. If the server's namespace also restricts incoming traffic, let in Pods with the label `backfabric.dev/postgres: "true"` from any namespace; the Job and the programs have it.

Good to know:

- Removing a database from the code keeps the database, its data and its login.
- To change a password, run `pulumi up --replace URN` with the URN of the program's `RandomPassword`, such as `agentmesh-postgres`; `pulumi stack --show-urns` lists them.
- Only the program's own login and the admin user may connect to its database. Databases that were there before keep their rights, and PostgreSQL lets every login connect to those by default. To close one, its owner runs `REVOKE CONNECT ON DATABASE … FROM PUBLIC`.
- The server gets each password as a SCRAM verifier, so that its logs never contain one. A service that accepts only plain passwords in `ALTER ROLE` does not work.

### Your own entrance

```ts
deployAgentMesh({
  database,
  entrance: existingEntrance({ host: "mesh.example.com", allowFrom: ["192.0.2.0/24"] }),
});
```

This runs a second router for programs outside the cluster and announces it as `/dns4/mesh.example.com/tcp/4501`. How connections get there is up to you: a VPN, a load balancer or something else. Have it pass them on to these ClusterIP Services in the namespace `agentmesh`, whose names do not change:

| Service | Port | What it is |
|---|---|---|
| `agentmesh` | 8080 | The controller's HTTP API, without TLS |
| `agentmesh-router-external` | 4501 | The router, reached at `host` |

`allowFrom` lists the CIDRs that may reach both ports. NetworkPolicies see the address a connection has when it arrives at the Pod: behind a proxy or a load balancer that translates addresses, that is the proxy's address, not the client's.

### Models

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
  runs: modelApi({ url: "https://api.anthropic.com", key: { secret: "claude", field: "token" } }),
  about: "Claude.",
},
```

**`api`** says which paths callers may use, all with `POST`. Everything else is refused:

| `api` | Paths |
|---|---|
| left out | `/v1/chat/completions` |
| `"openai"` | `/v1/chat/completions`, `/v1/responses`, `/v1/embeddings` |
| `"anthropic"` | `/v1/messages`, `/v1/messages/count_tokens` |

It also works for a provider that you run with a program of your own. Agents get it as `AGENT_MODEL_API`.

**`url`** is the address without `/v1`. **`reachableAt`** is where the API is, as [above](#your-own-postgresql). Without it, the provider may reach public addresses on port 443.

**`key`** names a Secret in the provider's own namespace, which is called like the provider, with `-` for `_`. The first `pulumi up` creates the namespace and then waits up to ten minutes for the Secret. Create it in a second terminal; type the key, Enter and Ctrl-D:

```sh
kubectl -n claude create secret generic claude --from-file=token=/dev/stdin
```

The provider's Mesh node sends the key as `Authorization: Bearer` in place of what the caller sent there. Pulumi never reads it. The node reads it when it starts, so restart it after a change:

```sh
kubectl -n claude rollout restart deployment/claude-mesh
```

For Claude, the key is an API key or a token of `claude setup-token`. The node passes the caller's other headers on as they are, and Anthropic accepts such a token only with the headers that Claude Code sends.

Nothing here limits what a model costs. Set a limit where you get the key.

## Develop

```sh
nix develop
npm ci
npm run check && npm test
npm run preview    # renders the example, without a cluster or secrets
```

What belongs in this repository: [AGENTS.md](AGENTS.md).

Licensed under the [Apache License 2.0](LICENSE).
