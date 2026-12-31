import { describe } from "@backfabric/pulumi-agent-network";
import { a2aAgent } from "@backfabric/pulumi-agent-network/agent";
import { mcpServer } from "@backfabric/pulumi-agent-network/mcp-server";
import { modelApi } from "@backfabric/pulumi-agent-network/model-api";

/** Everyone on the network. What is not written here is not allowed. */
export const network = describe({
  helper: {
    is: "agent",
    runsOn: "cluster",
    runs: a2aAgent("registry.example.org/agent:1.0.0"),
    about: "Answers the team's questions.",
    model: { from: "models", name: "example/model" },
    canCall: ["weather", "office_files"],
  },

  alice_laptop: {
    is: "client",
    runsOn: "Alice's laptop",
    about: "The coding agent Alice uses.",
    peerId: "example-peer-id-of-alices-laptop",
    canCall: ["helper"],
  },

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

  office_files: {
    is: "tool",
    runsOn: "Office server",
    about: "Finds and reads the files of the office.",
    peerId: "example-peer-id-of-the-office-server",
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

  claude: {
    is: "model provider",
    runsOn: "cluster",
    api: "anthropic",
    runs: modelApi({ url: "https://api.anthropic.com", key: { secret: "claude", field: "token" } }),
    about: "Claude. Agents never hold its key.",
  },
});
