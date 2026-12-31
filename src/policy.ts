import { calls, meshAddress, resourceName } from "./connections";
import type { Network, Participant } from "./language";

const ISSUER = "https://kubernetes.default.svc.cluster.local";

const workload = (namespace: string, account: string) => `user:system:serviceaccount:${namespace}:${account}`;
const router = (location: string) => workload("agentmesh", `agentmesh-router-${location}`);

type Policy = { roles: object[]; bindings: object[] };

const CHAT = "/v1/chat/completions";
const MODEL_PATHS = {
  openai: [CHAT, "/v1/responses", "/v1/embeddings"],
  anthropic: ["/v1/messages", "/v1/messages/count_tokens"],
};

/** Collects roles and who holds them. */
function policy() {
  const roles: { name: string }[] = [];
  const bindings: object[] = [];
  const bind = (role: string, ...members: string[]) => {
    const inCluster = members.every(member => member.startsWith("user:"));
    bindings.push({ role, members, ...(inCluster && { claims: { iss: ISSUER } }) });
  };
  return { roles, bindings, bind };
}

/** The platform's part of the Agent Mesh policy: its routers, one per location, may join. */
export function platformPolicy(locations: readonly string[]) {
  const { roles, bindings, bind } = policy();
  roles.push({ name: "mesh:role:router" });
  bind("mesh:role:router", ...locations.map(router));
  for (const location of locations) {
    const role = { name: `platform:router-${location}`, allowed_labels: [`network=${location}`] };
    roles.push(role);
    bind(role.name, router(location));
  }
  return { roles, bindings };
}

/** The participants' part of the Agent Mesh policy: who may join, publish and call what. */
export function meshPolicy(network: Network): Policy {
  // Permissions to call belong to the node, so only model providers that call nobody may share one.
  const outside = Object.values(network).filter(p => p.peerId !== undefined);
  const shared = outside.find(p => (p.is !== "model provider" || p.canCall?.length) && outside.filter(other => other.peerId === p.peerId).length > 1);
  if (shared) throw Error(`${shared.peerId}: peer ID of two participants, which would share their permissions`);

  const identity = (name: string, p: Participant) =>
    p.peerId !== undefined ? `node:${p.peerId}` : workload(resourceName(name), `${resourceName(name)}-mesh`);
  const participant = (name: string) => {
    const found = network[name];
    if (!found) throw Error(`${name}: not on the network`);
    return found;
  };
  const { roles, bindings, bind } = policy();

  // Programs outside the cluster join with an invitation instead.
  roles.push({ name: "mesh:role:node" });
  bind("mesh:role:node", ...Object.entries(network).filter(([, p]) => p.peerId === undefined).map(([name, p]) => identity(name, p)));
  for (const [name, p] of Object.entries(network)) {
    if (p.is === "client") continue;
    const role = `${resourceName(name)}-publish`;
    const publish = { name: role, allowed_publish: [meshAddress(name, p)] };
    roles.push(publish);
    bind(role, identity(name, p));
  }

  for (const { from, to } of calls(network)) {
    const called = participant(to);
    const address = meshAddress(to, called);
    const role = `${resourceName(from)}-to-${address.replace("://", "-")}`;
    const call = {
      name: role,
      allowed_targets: [identity(to, called)],
      // Callers find models and tools in the Mesh catalog, which lists only what they may call.
      allowed_services: called.is === "agent" ? [address] : [address, "system://mesh.catalog"],
      ...(called.is === "model provider" && {
        http: [{ service: address, methods: ["POST"], paths: called.api ? MODEL_PATHS[called.api] : [CHAT] }],
      }),
    };
    roles.push(call);
    bind(role, identity(from, participant(from)));
  }
  return { roles, bindings };
}
