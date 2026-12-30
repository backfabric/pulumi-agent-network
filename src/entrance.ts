import type * as k8s from "@pulumi/kubernetes";
import type { Peer } from "./kubernetes/access";

/** A way into the Mesh for programs outside the cluster. */
export type Entrance = {
  /** The DNS name under which the Mesh router is reached there. */
  readonly routerHost: string;
  /** The Pods or addresses from which connections through it arrive. */
  readonly from: readonly Peer[];
  /** Publishes the controller's HTTP API on port 8080 and the router's TCP port 4501. */
  publish(mesh: {
    namespace: k8s.core.v1.Namespace;
    api: k8s.core.v1.Service;
    routerLabels: Record<string, string>;
  }): void;
};
