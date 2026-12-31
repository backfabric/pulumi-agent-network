import type { Network, Participant } from "./language";

/** Its name in Kubernetes and in Mesh addresses, where underscores are not allowed. */
export const resourceName = (name: string) => name.replaceAll("_", "-");

/** The Mesh address others call a participant at. */
export function meshAddress(name: string, participant: Participant): string {
  switch (participant.is) {
    case "agent": return `a2a://${resourceName(name)}`;
    case "model provider": return `inference://${resourceName(name)}`;
    case "tool": return `mcp://${resourceName(name)}`;
    case "client": throw Error(`${name}: a client cannot be called`);
  }
}

/** Who calls whom: what `canCall` says, and each agent its model. */
export function calls(network: Network): { from: string; to: string }[] {
  return Object.entries(network).flatMap(([from, p]) => {
    if (!/^[a-z]([a-z0-9_]{0,43}[a-z0-9])?$/.test(from)) throw Error(`${from}: not a valid name`);
    const to = new Set<string>(p.canCall);
    if (p.is === "agent" && p.model) {
      if (network[p.model.from]?.is !== "model provider") throw Error(`${from}: ${p.model.from} is not a model provider`);
      to.add(p.model.from);
    }
    return [...to].map(to => ({ from, to }));
  });
}
