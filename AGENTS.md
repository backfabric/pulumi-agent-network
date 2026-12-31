# AGENTS.md

Pulumi modules for networks of AI agents. What they do and how they are used: [README.md](README.md).

## What belongs here

A module belongs here when all three are true:

1. It is about a network of agents: it helps to set one up, connect it or run something on it.
2. Somebody else can use it as it is.
3. Every module can be left out: whoever does not use it gets nothing of it, and the rest still works. A module takes what it needs from others as an argument, such as a `Database` or an `Entrance`.

What can be a tool does not belong here. The library runs any MCP server and knows none: mail, chats, storage and the like are images that a network brings. An agent speaks A2A and nothing else, so a new channel changes neither the agent nor this library.

Add a module when a network that runs needs it, not in advance.

The description of a network, `src/language.ts` and what `src/connections.ts` derives from it, does not know Kubernetes. The building blocks that do are in `src/kubernetes/`.

## Boundary

- This repository is public and knows no particular network. Names, domains, mail addresses, peer IDs, tailnets, machines and secrets belong to the repository of the network that uses it. When one is needed here, it becomes an argument or a stack setting.
- Examples and tests use the invented network in `example/` with documentation values: `example.com`, `example.org`, 192.0.2.0/24.
- Commit messages, issues and pull requests follow the same rule.

## Documentation

A change to what a module offers, needs or is called updates every place that describes it, in the same piece of work:

- [README.md](README.md), the reference, and `example/`, which `npm run preview` renders.
- <https://backfabric.dev/software/>, a short introduction in [backfabric.dev](https://github.com/backfabric/backfabric.dev), `src/software.njk`. It links to the headings `What the cluster needs`, `Your own PostgreSQL`, `Your own entrance`, `Models` and `Tools` of the README. A push there publishes, so it follows the release.

## Versions

Every merge to `main` that changes the package publishes a new version on npm by itself. npm trusts the workflow `main.yml` for that; there is no token. The title of a pull request becomes the commit, so it decides the version: `feat:` or a breaking change (`feat!:`, `fix!:`) raises the middle number while the package is below 1.0; `fix:`, `perf:` and `refactor:` raise the last; `docs:`, `test:`, `ci:` and `chore:` release nothing.

## Checks

`nix develop`, then `npm ci && npm run check && npm test && npm run preview`.
