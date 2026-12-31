import * as k8s from "@pulumi/kubernetes";
import { resourceName } from "./connections";
import { closedNamespace, mesh } from "./kubernetes/access";
import { provider } from "./kubernetes/cluster";
import { meshDeployment, meshSocketMount } from "./kubernetes/mesh-node";
import { restricted } from "./kubernetes/pods";
import type { Agent } from "./language";
import type { Program } from "./program";

/**
 * Runs an agent from any image that serves A2A and follows this contract:
 *
 * - `prepare` runs first and writes two files to /run/agent: `a2a-token`, with which the agent
 *   accepts calls, and `mesh-api-token`, with which it will call the Mesh.
 * - `run` serves A2A at 127.0.0.1:8081 and calls the Mesh at 127.0.0.1:8080. /mesh-run/node.sock
 *   finds other participants.
 * - Both get AGENT_NAME, AGENT_ABOUT, AGENT_MODEL, AGENT_MODEL_FROM, the model provider's name, and
 *   AGENT_MODEL_API, "openai" or "anthropic".
 * - AGENT_TOOLS names the tools it may call, separated by commas. `weather` is `mcp://weather` in the Mesh.
 * - /data is the agent's disk and /tmp is writable; the rest is read-only. The user is 65532.
 *
 * The agent reaches the Mesh and nothing else.
 */
export const a2aAgent = (image: string): Program<Agent> => ({ name: participant, participant: agent, network, policy }) => {
  const name = resourceName(participant);
  const namespace = closedNamespace(name, mesh);
  const options = { provider: provider(), parent: namespace };
  const metadata = { namespace: namespace.metadata.name };

  const data = new k8s.core.v1.PersistentVolumeClaim(`${name}-data`, {
    metadata: { ...metadata, name: "data", annotations: { "pulumi.com/skipAwait": "true" } }, // Binds once the Pod starts.
    spec: { storageClassName: "local-path", accessModes: ["ReadWriteOnce"], resources: { requests: { storage: "5Gi" } } },
  }, { ...options, protect: true });

  const from = network[agent.model.from];
  const api = from?.is === "model provider" && from.api || "openai";
  const tools = (agent.canCall ?? []).filter(to => network[to]?.is === "tool").map(resourceName);
  const container = (step: "prepare" | "run") => ({
    name: step === "run" ? "agent" : step,
    image,
    args: [step],
    env: [
      { name: "AGENT_NAME", value: name },
      { name: "AGENT_ABOUT", value: agent.about },
      { name: "AGENT_MODEL", value: agent.model.name },
      { name: "AGENT_MODEL_FROM", value: resourceName(agent.model.from) },
      { name: "AGENT_MODEL_API", value: api },
      { name: "AGENT_TOOLS", value: tools.join(",") },
    ],
    securityContext: restricted,
    resources: { requests: { cpu: "100m", memory: "384Mi" }, limits: { cpu: "1", memory: "1Gi" } },
    volumeMounts: [
      { name: "data", mountPath: "/data" },
      { name: "tokens", mountPath: "/run/agent", readOnly: step === "run" },
      { name: "tmp", mountPath: "/tmp" },
      ...(step === "run" ? [meshSocketMount] : []),
    ],
  });

  meshDeployment(name, namespace, {
    node: {
      services: [{
        type: "a2a", name, description: agent.about,
        target_url: "http://127.0.0.1:8081", target_auth_path: "/run/agent/a2a-token",
      }],
    },
    nodeArgs: ["--bind-addr=127.0.0.1:8080", "--api-token-path=/run/agent/mesh-api-token"],
    nodeMounts: [{ name: "tokens", mountPath: "/run/agent", readOnly: true }],
    initContainers: [container("prepare")],
    containers: [container("run")],
    volumes: [
      { name: "data", persistentVolumeClaim: { claimName: data.metadata.name } },
      { name: "tokens", emptyDir: { medium: "Memory", sizeLimit: "1Mi" } },
      { name: "tmp", emptyDir: { sizeLimit: "1Gi" } },
    ],
  }, { dependsOn: policy });
};
