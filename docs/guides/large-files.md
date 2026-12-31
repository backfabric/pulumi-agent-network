---
title: "Large files"
description: "What fits into a call to a tool, and how to send more."
---

A model cannot write a file into a call, so the program around it has to send the file. There are limits on the way to a tool, and none that we found on the way back:

| How the caller sends it | Limit |
|---|---|
| `call_remote_tool` of its Mesh node | 4 MiB for the whole call, about 3 MB of file in Base64 |
| An MCP call to `/mesh/PEER/mcp/weather` of its Mesh node | 16 MiB, about 12 MB of file in Base64 |
| `PUT` to `/mesh/PEER/mcp/weather/ANYTHING` | None found; the tests send 20 MB. The server gets it at `/mcp/ANYTHING` |

The same `canCall` covers all three. Agent Mesh does not document `PUT` to a tool. If you do not want to rely on it, send the file in parts with several calls.
