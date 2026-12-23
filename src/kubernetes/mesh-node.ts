import * as k8s from "@pulumi/kubernetes";
import type * as pulumi from "@pulumi/pulumi";
import { type Access, allow, mesh } from "./access";
import { provider } from "./cluster";
import { MESH_CONTROLLER, meshToken, meshTokenMount, restricted, restrictedPod } from "./pods";

type Container = k8s.types.input.core.v1.Container;
type Volume = k8s.types.input.core.v1.Volume;
type Mount = k8s.types.input.core.v1.VolumeMount;

/** Mounted by the containers that call the Mesh through the local node. */
export const meshSocketMount: Mount = { name: "mesh-socket", mountPath: "/mesh-run", readOnly: true };

/**
 * A one-replica Deployment with an Agent Mesh node beside the application's containers.
 * It joins the Mesh as the ServiceAccount <id>-mesh, the identity the policy grants access to.
 */
export function meshDeployment(id: string, namespace: k8s.core.v1.Namespace, args: {
  /** What the node publishes, in agentmesh-node.yaml's format. */
  node: { services: object[]; attenuation?: object };
  access?: Access[];
  /** The machine to run on; any suitable one by default. */
  machine?: string | undefined;
  /** Extra flags for the node; by default it serves only its Unix socket. */
  nodeArgs?: string[];
  initContainers?: Container[];
  containers?: Container[];
  volumes?: Volume[];
  /** Extra mounts for the node itself, such as the credential of the service it publishes. */
  nodeMounts?: Mount[];
}, options: { dependsOn?: pulumi.Resource } = {}) {
  const name = `${id}-mesh`;
  const labels = { "app.kubernetes.io/name": name };
  const child = { provider: provider(), parent: namespace };

  const account = new k8s.core.v1.ServiceAccount(name, {
    metadata: { name, namespace: namespace.metadata.name },
    automountServiceAccountToken: false,
  }, child);
  const config = new k8s.core.v1.ConfigMap(name, {
    metadata: { namespace: namespace.metadata.name },
    data: { "agentmesh-node.yaml": JSON.stringify({ version: "v1alpha1", ...args.node }, null, 2) },
  }, child);

  // The node's key, which is its Mesh address: others look it up once and keep calling the same one.
  const state = new k8s.core.v1.PersistentVolumeClaim(name, {
    metadata: { name, namespace: namespace.metadata.name, annotations: { "pulumi.com/skipAwait": "true" } }, // Binds once the Pod starts.
    spec: { storageClassName: "local-path", accessModes: ["ReadWriteOnce"], resources: { requests: { storage: "1Gi" } } },
  }, child);

  return new k8s.apps.v1.Deployment(name, {
    metadata: { name, namespace: namespace.metadata.name },
    spec: {
      replicas: 1,
      strategy: { type: "Recreate" },
      selector: { matchLabels: labels },
      template: {
        metadata: { labels: { ...labels, ...allow(mesh, ...(args.access ?? [])) } },
        spec: {
          ...restrictedPod,
          serviceAccountName: account.metadata.name,
          // Choosing a machine by name overrules the taints that keep other programs off it.
          ...(args.machine && {
            nodeSelector: { "kubernetes.io/hostname": args.machine },
            tolerations: [{ operator: "Exists", effect: "NoSchedule" }],
          }),
          initContainers: args.initContainers ?? [],
          containers: [...(args.containers ?? []), {
            name: "agentmesh-node",
            image: "ghcr.io/google/agentmesh-node:v0.4.0@sha256:b134897b1e7c7603febcfce312b82ab4fc889f2fbc9122b9a311928b8eb96556",
            args: [
              "run",
              "--data-dir=/state",
              "--operator-socket-path=",
              "--config=/etc/agentmesh/agentmesh-node.yaml",
              `--control-plane=${MESH_CONTROLLER}`,
              "--jwt-path=/var/run/secrets/agentmesh/token",
              "--insecure-control-plane",
              "--listen=/ip4/127.0.0.1/tcp/0",
              "--announce-private=false",
              "--socket-path=/mesh-run/node.sock",
              "--metrics-addr=0.0.0.0:9090",
              ...(args.nodeArgs ?? ["--bind-addr="]),
            ],
            ports: [{ name: "metrics", containerPort: 9090 }],
            readinessProbe: { httpGet: { path: "/readyz", port: "metrics" } },
            securityContext: restricted,
            resources: { requests: { cpu: "100m", memory: "128Mi" }, limits: { cpu: "500m", memory: "256Mi" } },
            volumeMounts: [
              { name: "mesh-config", mountPath: "/etc/agentmesh", readOnly: true },
              { name: "mesh-socket", mountPath: "/mesh-run" },
              { name: "mesh-state", mountPath: "/state" },
              meshTokenMount,
              ...(args.nodeMounts ?? []),
            ],
          }],
          volumes: [
            { name: "mesh-config", configMap: { name: config.metadata.name } },
            { name: "mesh-socket", emptyDir: { medium: "Memory", sizeLimit: "1Mi" } },
            { name: "mesh-state", persistentVolumeClaim: { claimName: state.metadata.name } },
            meshToken,
            ...(args.volumes ?? []),
          ],
        },
      },
    },
  }, { ...child, ...options });
}
