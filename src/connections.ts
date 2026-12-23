import type { Agent, Network, Participant } from "./language";

export type Mailbox = { readonly address: string; readonly agent: string; readonly acceptsFrom: readonly string[] };

/** Its name in Kubernetes and in Mesh addresses, where underscores are not allowed. */
export const resourceName = (name: string) => name.replaceAll("_", "-");

/** The Mesh address others call a participant at. */
export function meshAddress(name: string, participant: Participant): string {
  switch (participant.is) {
    case "agent": return `a2a://${resourceName(name)}`;
    case "model provider": return `inference://${resourceName(name)}`;
    case "mail service": return "mcp://email";
    case "client": throw Error(`${name}: a client cannot be called`);
  }
}

export function agents(network: Network): [name: string, agent: Agent][] {
  return Object.entries(network).flatMap(([name, p]) => p.is === "agent" ? [[name, p]] : []);
}

export function mailboxes(network: Network): Mailbox[] {
  const boxes = agents(network).flatMap(([agent, { mailbox }]) => mailbox ? [{ ...mailbox, agent }] : []);
  const addresses = boxes.map(box => box.address.toLowerCase());
  const repeated = addresses.find((address, i) => addresses.indexOf(address) !== i);
  if (repeated) throw Error(`${repeated}: used by two agents`);
  return boxes;
}

/** Who calls whom: what `canCall` says, each agent its model, and the mail service each mailbox's agent. */
export function calls(network: Network): { from: string; to: string }[] {
  for (const name of Object.keys(network)) {
    if (!/^[a-z]([a-z0-9_]{0,43}[a-z0-9])?$/.test(name)) throw Error(`${name}: not a valid name`);
  }
  const every = (is: Participant["is"]) => Object.entries(network).flatMap(([name, p]) => p.is === is ? [name] : []);
  const mail = every("mail service");
  if (mail.length > 1) throw Error(`${mail.join(", ")}: there may be only one mail service`);

  const boxes = mailboxes(network);
  if (boxes.length && !mail.length) throw Error("mailboxes need a mail service");
  for (const [name, { model }] of agents(network)) {
    if (!every("model provider").includes(model.from)) throw Error(`${name}: ${model.from} is not a model provider`);
  }

  return Object.entries(network).flatMap(([from, p]) => {
    const to = new Set<string>(p.canCall);
    if (p.is === "agent") to.add(p.model.from);
    if (from === mail[0]) for (const box of boxes) to.add(box.agent);
    return [...to].map(to => ({ from, to }));
  });
}
