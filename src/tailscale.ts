import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import type { Entrance } from "./entrance";
import { pods } from "./kubernetes/access";
import { kubeVersion, provider } from "./kubernetes/cluster";

/**
 * The Tailscale operator and two proxies, which make the Mesh reachable from a tailnet and nowhere
 * else. `tailnet` is its DNS name, such as "example.ts.net".
 */
export function deployTailscale({ tailnet }: { tailnet: string }): Entrance {
  const oauth = new pulumi.Config().requireSecretObject<{ client_id: string; client_secret: string }>("tailscaleOauth");

  const namespace = new k8s.core.v1.Namespace("tailscale", { metadata: { name: "tailscale" } }, { provider: provider() });
  const credentials = new k8s.core.v1.Secret("operator-oauth", {
    metadata: { name: "operator-oauth", namespace: namespace.metadata.name },
    stringData: oauth,
  }, { provider: provider(), parent: namespace });

  const operator = new k8s.helm.v4.Chart("tailscale-operator", {
    chart: "tailscale-operator",
    version: "1.106.4",
    repositoryOpts: { repo: "https://pkgs.tailscale.com/helmcharts" },
    namespace: namespace.metadata.name,
    kubeVersion: kubeVersion(),
    values: {
      operatorConfig: { defaultTags: ["tag:k3s-tailnet-operator"], image: { repository: "ghcr.io/tailscale/k8s-operator" } },
      proxyConfig: { defaultTags: "tag:k3s-tailnet-proxy", image: { repository: "ghcr.io/tailscale/tailscale" } },
    },
  }, { provider: provider(), dependsOn: credentials });

  // Two proxies on different nodes publish Services to the tailnet, never to the internet.
  const labels = { "tailnet-ingress": "true" };
  const proxyClass = new k8s.apiextensions.CustomResource("private-ingress-class", {
    apiVersion: "tailscale.com/v1alpha1",
    kind: "ProxyClass",
    metadata: { name: "private-ingress" },
    spec: {
      statefulSet: {
        pod: {
          labels: labels,
          topologySpreadConstraints: [{
            maxSkew: 1,
            topologyKey: "kubernetes.io/hostname",
            whenUnsatisfiable: "DoNotSchedule",
            labelSelector: { matchLabels: labels },
          }],
          tailscaleContainer: { resources: { requests: { cpu: "50m", memory: "64Mi" }, limits: { memory: "256Mi" } } },
        },
      },
    },
  }, { provider: provider(), dependsOn: operator });
  const ingress = new k8s.apiextensions.CustomResource("private-ingress", {
    apiVersion: "tailscale.com/v1alpha1",
    kind: "ProxyGroup",
    metadata: { name: "private-ingress", annotations: { "pulumi.com/waitFor": "condition=ProxyGroupReady" } },
    spec: { type: "ingress", replicas: 2, proxyClass: proxyClass.metadata.name, tags: ["tag:k3s-tailnet-proxy"] },
  }, { provider: provider(), dependsOn: operator });

  const annotations = {
    "tailscale.com/proxy-group": "private-ingress",
    "tailscale.com/tags": "tag:k3s-tailnet-service",
  };
  return {
    routerHost: `mesh-router.${tailnet}`,
    from: [pods(labels, "tailscale")],
    publish({ namespace, api, routerLabels }) {
      const options = { provider: provider(), parent: namespace, dependsOn: ingress };
      new k8s.networking.v1.Ingress("mesh-api", {
        metadata: { name: "mesh-api", namespace: namespace.metadata.name, annotations },
        spec: {
          ingressClassName: "tailscale",
          tls: [{ hosts: ["mesh-api"] }],
          rules: [{
            http: { paths: [{ path: "/", pathType: "Prefix", backend: { service: { name: api.metadata.name, port: { number: 8080 } } } }] },
          }],
        },
      }, options);
      new k8s.core.v1.Service("mesh-router", {
        metadata: {
          name: "mesh-router",
          namespace: namespace.metadata.name,
          annotations: { ...annotations, "tailscale.com/hostname": "mesh-router" },
        },
        spec: {
          type: "LoadBalancer",
          loadBalancerClass: "tailscale",
          allocateLoadBalancerNodePorts: false,
          selector: routerLabels,
          ports: [{ name: "p2p-tcp", port: 4501, targetPort: 4501 }],
        },
      }, options);
    },
  };
}
