import { resourceName } from "./connections";
import { closedNamespace, internet, mesh, type ReachableAt, reach } from "./kubernetes/access";
import { meshDeployment, meshSocketMount } from "./kubernetes/mesh-node";
import { restricted, type SecretField } from "./kubernetes/pods";
import type { Tool } from "./language";
import type { Program } from "./program";

/**
 * Runs a tool from any image that serves MCP over streamable HTTP. Its user is 65532, /tmp is
 * writable and the rest is read-only. Only the Mesh node beside it can reach it.
 *
 * With `canCall`, the tool finds the Mesh at /mesh-run/node.sock and can call others itself.
 */
export const mcpServer = ({ image, port, path = "/mcp", env = {}, secretEnv = {}, access }: {
  image: string;
  /** Where the image serves MCP. */
  port: number;
  path?: string;
  env?: Record<string, string>;
  /** Variables from Secrets in the tool's own namespace. */
  secretEnv?: Record<string, SecretField>;
  /** What the tool reaches besides the Mesh: public addresses on port 443, or one server. */
  access?: "internet" | ReachableAt;
}): Program<Tool> => ({ name: participant, participant: { runsOn, canCall = [] }, policy }) => {
  const name = resourceName(participant);
  const reached = access === undefined ? [] : [access === "internet" ? internet : reach("mcp-server", access)];
  meshDeployment(name, closedNamespace(name, mesh, ...reached), {
    access: reached,
    machine: runsOn === "cluster" ? undefined : runsOn,
    node: { services: [{ type: "mcp", name, target_url: `http://127.0.0.1:${port}${path}` }] },
    // The node announces only a server that answers, so the server starts first and keeps running.
    initContainers: [{
      name: "server",
      image,
      restartPolicy: "Always",
      env: [
        ...Object.entries(env).map(([name, value]) => ({ name, value })),
        ...Object.entries(secretEnv).map(([name, { secret, field }]) => ({ name, valueFrom: { secretKeyRef: { name: secret, key: field } } })),
      ],
      startupProbe: { tcpSocket: { port }, periodSeconds: 2, failureThreshold: 90 },
      securityContext: restricted,
      resources: { requests: { cpu: "50m", memory: "128Mi" }, limits: { cpu: "1", memory: "512Mi" } },
      volumeMounts: [{ name: "tmp", mountPath: "/tmp" }, ...(canCall.length ? [meshSocketMount] : [])],
    }],
    volumes: [{ name: "tmp", emptyDir: { sizeLimit: "1Gi" } }],
  }, { dependsOn: policy });
};
