import type * as k8s from "@pulumi/kubernetes";

/** A field of a Secret that is already in the cluster. Pulumi never reads it. */
export type SecretField = { secret: string; field: string };

type PodSpec = k8s.types.input.core.v1.PodSpec;
type Volume = k8s.types.input.core.v1.Volume;

/** The restricted Pod profile every workload here runs with. */
export const restrictedPod = {
  automountServiceAccountToken: false,
  enableServiceLinks: false,
  securityContext: {
    runAsNonRoot: true,
    runAsUser: 65532,
    runAsGroup: 65532,
    fsGroup: 65532,
    // Otherwise every new Pod opens all files on a volume to the group, also those a program keeps to itself.
    fsGroupChangePolicy: "OnRootMismatch",
    seccompProfile: { type: "RuntimeDefault" },
  },
} satisfies Partial<PodSpec>;

export const restricted = {
  allowPrivilegeEscalation: false,
  readOnlyRootFilesystem: true,
  capabilities: { drop: ["ALL"] },
};

export const MESH_CONTROLLER = "http://agentmesh.agentmesh.svc.cluster.local:8080";

/** The Pod's Kubernetes identity, which Agent Mesh accepts as its workload identity. */
export const meshToken: Volume = {
  name: "mesh-token",
  projected: {
    defaultMode: 0o440,
    sources: [{ serviceAccountToken: { path: "token", audience: "agentmesh-audience", expirationSeconds: 3600 } }],
  },
};
export const meshTokenMount = { name: "mesh-token", mountPath: "/var/run/secrets/agentmesh", readOnly: true };
