import * as k8s from "@pulumi/kubernetes";
import type * as pulumi from "@pulumi/pulumi";
import { provider } from "./cluster";

export type Peer = k8s.types.input.networking.v1.NetworkPolicyPeer;
type EgressRule = k8s.types.input.networking.v1.NetworkPolicyEgressRule;
type Labels = Record<string, string>;

/** Something a Pod may reach. Everything else, in both directions, is closed. */
export type Access = { readonly name: string; readonly egress: EgressRule[] };

const accessLabel = (access: Access) => `backfabric.dev/${access.name}`;

/** Pod labels that open the given access. */
export const allow = (...access: Access[]): Labels => Object.fromEntries(access.map(a => [accessLabel(a), "true"]));

export const pods = (matchLabels: Labels, namespace?: string): Peer => ({
  podSelector: { matchLabels },
  ...(namespace && { namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": namespace } } }),
});

/** Pods in any namespace that were given this access. */
export const holders = (access: Access): Peer => ({
  podSelector: { matchLabels: allow(access) },
  namespaceSelector: {},
});

export const tcp = (port: number) => [{ protocol: "TCP", port }];

/** Where a server is: its Pods or its addresses, and the port that it listens on itself. */
export type ReachableAt = { port: number } & ({ namespace: string; podLabels: Labels } | { cidr: string });

export const reach = (name: string, at: ReachableAt): Access => ({
  name,
  egress: [{
    to: ["cidr" in at ? { ipBlock: { cidr: at.cidr } } : pods(at.podLabels, at.namespace)],
    ports: tcp(at.port),
  }],
});

export const mesh: Access = {
  name: "mesh",
  egress: [
    { to: [pods({ "app.kubernetes.io/name": "agentmesh" }, "agentmesh")], ports: tcp(8080) },
    { to: [pods({ "app.kubernetes.io/name": "agentmesh-router" }, "agentmesh")], ports: tcp(4501) },
  ],
};

export const internet: Access = {
  name: "internet",
  egress: [{
    to: [{
      ipBlock: {
        cidr: "0.0.0.0/0",
        except: ["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16", "224.0.0.0/3"],
      },
    }],
    ports: tcp(443),
  }],
};

/** Looking up names in the cluster's DNS. */
export const dns: EgressRule = {
  to: [pods({ "k8s-app": "kube-dns" }, "kube-system")],
  ports: [{ protocol: "UDP", port: 53 }, { protocol: "TCP", port: 53 }],
};

/** A namespace that denies all traffic except DNS and the listed access, for Pods labelled with `allow`. */
export function closedNamespace(name: string, ...access: Access[]): k8s.core.v1.Namespace {
  const namespace = new k8s.core.v1.Namespace(name, {
    metadata: { name, labels: { "pod-security.kubernetes.io/enforce": "restricted" } },
  }, { provider: provider() });

  networkPolicy(namespace, `${name}-default`, {
    podSelector: {},
    policyTypes: ["Ingress", "Egress"],
    egress: [dns],
  });
  for (const a of access) {
    networkPolicy(namespace, `${name}-${a.name}`, {
      podSelector: { matchLabels: allow(a) },
      policyTypes: ["Egress"],
      egress: a.egress,
    });
  }
  return namespace;
}

export function networkPolicy(
  namespace: k8s.core.v1.Namespace,
  name: string,
  spec: pulumi.Input<k8s.types.input.networking.v1.NetworkPolicySpec>,
) {
  return new k8s.networking.v1.NetworkPolicy(name, {
    metadata: { name, namespace: namespace.metadata.name },
    spec,
  }, { provider: provider(), parent: namespace });
}
