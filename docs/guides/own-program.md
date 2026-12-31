---
title: "A program of your own"
description: "Run something that no module covers."
---

`runs` takes any function that deploys the participant. Write one when no module fits, for example for a tool that keeps data on a disk.

```ts
import { type Program, resourceName, type Tool } from "@backfabric/pulumi-agent-network";
import { closedNamespace, mesh, meshDeployment, restricted } from "@backfabric/pulumi-agent-network/kubernetes";

export const notes: Program<Tool> = ({ name: participant, policy }) => {
  const name = resourceName(participant);
  meshDeployment(name, closedNamespace(name, mesh), {
    node: { services: [{ type: "mcp", name, target_url: "http://127.0.0.1:8000/mcp" }] },
    containers: [{ name: "notes", image: "registry.example.org/notes:1.0.0", securityContext: restricted }],
  }, { dependsOn: policy });
};
```

- `closedNamespace` makes a namespace that denies all traffic except DNS and the access you list.
- `meshDeployment` runs your containers beside a Mesh node. The node publishes what `services` names, and joins with the identity that the permissions are for. Do not rename either.
- `policy` has to be there first, so pass it in `dependsOn`.

The modules are written the same way. Start from the source of [mcpServer](https://github.com/backfabric/pulumi-agent-network/blob/main/src/mcp-server.ts) or [modelApi](https://github.com/backfabric/pulumi-agent-network/blob/main/src/model-api.ts).
