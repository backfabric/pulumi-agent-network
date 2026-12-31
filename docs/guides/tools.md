---
title: "Tools"
description: "Run any MCP server for agents and clients."
---

`mcpServer` runs any MCP server from its image and gives it to those you name:

```ts
weather: {
  is: "tool",
  runsOn: "cluster",
  runs: mcpServer({
    image: "registry.example.org/weather:1.0.0",
    port: 8000,
    env: { UNITS: "metric" },
    secretEnv: { API_KEY: { secret: "weather", field: "api-key" } },
    access: "internet",
  }),
  about: "Tells the weather.",
},
helper: {
  is: "agent",
  // …
  canCall: ["weather"],
},
```

## Who may call it

A tool is an MCP server, and others call it at `mcp://weather`. Only those that list it in `canCall` can call it. Others do not see it when they search for tools; whoever knows its exact name can look up its address, and is refused there. Agents get the names of their tools as `AGENT_TOOLS`.

## Set it up

### The image

It serves MCP over streamable HTTP on `port`, at `path`, by default `/mcp`. It runs as user 65532 and may write to `/tmp`, which does not survive a restart. Only the Mesh node beside it can reach it. A tool that keeps data needs [a program of your own](/docs/guides/own-program/).

### Secrets

`secretEnv` names Secrets in the tool's own namespace. Create them during the first `pulumi up`, like [the key of a model](/docs/guides/models/#the-key), and restart the tool after a change. Pulumi never reads them. What the image tells its callers is up to the image.

### What it reaches

`access` is what the tool reaches besides the Mesh: `"internet"` for public addresses on port 443, or one server as in [`reachableAt`](/docs/guides/postgresql/#where-it-is). Without it, nothing.

## Outside the cluster

A tool that runs elsewhere has a `peerId` instead of `runs`. [Its owner connects it](/docs/guides/joining/#offer-something-to-others), and others call it in the same way.

## Related

- [Bring in mail or a chat](/docs/guides/connector/)
- [Send large files](/docs/guides/large-files/)
