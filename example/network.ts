import { describe } from "@backfabric/pulumi-agent-network";
import { a2aAgent } from "@backfabric/pulumi-agent-network/agent";
import { modelGateway } from "./programs/model-gateway";

/** Everyone on the network. What is not written here is not allowed. */
export const network = describe({
  helper: {
    is: "agent",
    runsOn: "cluster",
    runs: a2aAgent("registry.example.org/agent:1.0.0"),
    about: "Answers the team's questions. Has no tools.",
    model: { from: "models", name: "example/model" },
  },

  alice_laptop: {
    is: "client",
    runsOn: "Alice's laptop",
    about: "The coding agent Alice uses.",
    peerId: "example-peer-id-of-alices-laptop",
    canCall: ["helper"],
  },

  models: {
    is: "model provider",
    runsOn: "office-server",
    runs: modelGateway,
    about: "Gives agents their models, so that they never hold a provider's key.",
  },
});
