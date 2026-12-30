import type { Entrance } from "./entrance";

/**
 * A way into the Mesh that you run yourself: a VPN, a load balancer or anything else that passes
 * TCP connections on. Point it at these Services in the namespace `agentmesh`:
 *
 * - `agentmesh`, port 8080: the controller's HTTP API
 * - `agentmesh-router-external`, port 4501: the router, which programs outside reach at `host`
 */
export const existingEntrance = ({ host, allowFrom }: {
  /** The DNS name under which programs outside the cluster reach the router. */
  host: string;
  /** The CIDRs from which connections arrive at the Pods, after any address translation on the way. */
  allowFrom: string[];
}): Entrance => ({
  routerHost: host,
  from: allowFrom.map(cidr => ({ ipBlock: { cidr } })),
  publish: () => {}, // The Services above are there with any entrance.
});
