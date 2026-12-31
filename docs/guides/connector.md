---
title: "Bring in mail or a chat"
description: "A connector passes on what arrives, and the agent stays as it is."
---

Mail, a chat or a web hook reaches an agent through a connector. A connector is a [tool](/docs/guides/tools/) that may also call the agent:

```ts
chat: {
  is: "tool",
  runsOn: "cluster",
  runs: mcpServer({
    image: "registry.example.org/chat:1.0.0",
    port: 8000,
    secretEnv: { BOT_TOKEN: { secret: "chat", field: "bot-token" } },
    access: "internet",
  }),
  about: "Passes on what arrives in the team's chat, and answers there.",
  canCall: ["helper"],
},
helper: {
  is: "agent",
  // …
  canCall: ["chat"],
},
```

- `canCall: ["helper"]` lets the connector give the agent a message over A2A.
- `canCall: ["chat"]` lets the agent write to the chat on its own. Leave it out if the agent only answers.

Who may write to the agent, and which address or channel it has, are settings of the connector's image. The network does not know them.

## How the connector calls the agent

With `canCall`, the image finds its Mesh node at the Unix socket `/mesh-run/node.sock`. It looks up the agent there, then talks to it over A2A:

```sh
curl --unix-socket /mesh-run/node.sock 'http://localhost/mesh/service/discover?type=a2a&name=helper'
```

The answer has a `local_proxy_url`, the agent's address on that socket.

A connector that has to reach a chat behind something other than HTTPS on port 443, such as an IMAP server, names that server in `access`.
