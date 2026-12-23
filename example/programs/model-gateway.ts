import { type ModelProvider, type Program, resourceName } from "@backfabric/pulumi-agent-network";
import { closedNamespace, internet, mesh, meshDeployment, restricted } from "@backfabric/pulumi-agent-network/kubernetes";

/** A program of your own: a gateway with an OpenAI-compatible API on port 8000. */
export const modelGateway: Program<ModelProvider> = ({ name: participant, participant: { runsOn }, policy }) => {
  const name = resourceName(participant);
  meshDeployment(name, closedNamespace(name, mesh, internet), {
    access: [internet],
    machine: runsOn === "cluster" ? undefined : runsOn,
    node: { services: [{ type: "inference", name, target_url: "http://127.0.0.1:8000" }] },
    containers: [{ name: "gateway", image: "registry.example.org/gateway:1.0.0", securityContext: restricted }],
  }, { dependsOn: policy });
};
