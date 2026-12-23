import { strict as assert } from "node:assert";
import { test } from "node:test";
import { network } from "../example/network";
import { calls, mailboxes } from "../src/connections";
import type { MailService, Network } from "../src/language";
import { meshPolicy, platformPolicy } from "../src/policy";

type Role = { name: string; allowed_services?: string[]; allowed_publish?: string[] };
type Binding = { role: string; members: string[]; claims?: object };

const HELPER = "user:system:serviceaccount:helper:helper-mesh";
const LAPTOP = "node:example-peer-id-of-alices-laptop";

const mail: MailService = { is: "mail service", runsOn: "cluster", runs: () => {}, about: "Carries mail." };
const mailbox = { address: "helper@example.org", acceptsFrom: ["alice@example.com"] };
const withMail: Network = { ...network, helper: { ...network.helper, mailbox }, mail } as Network;

const policy = meshPolicy(network);
const roles = policy.roles as Role[];
const bindings = policy.bindings as Binding[];
const members = (role: Role) => bindings.filter(b => b.role === role.name).flatMap(b => b.members);

test("only Alice's laptop may call the helper", () => {
  const callers = roles.filter(r => r.allowed_services?.includes("a2a://helper")).flatMap(members);
  assert.deepEqual(callers, [LAPTOP]);
});

test("the helper may publish itself and call its model, nothing else", () => {
  const own = roles.filter(r => members(r).includes(HELPER));
  assert.deepEqual(own.flatMap(r => r.allowed_publish ?? []), ["a2a://helper"]);
  assert.deepEqual(own.flatMap(r => r.allowed_services ?? []).sort(), ["inference://models", "system://mesh.catalog"]);
});

test("cluster identities are bound to the cluster's issuer; programs elsewhere never join as workloads", () => {
  for (const b of bindings) assert.equal(b.members.some(m => m.startsWith("user:")), b.claims !== undefined);
  assert.ok(!bindings.find(b => b.role === "mesh:role:node")!.members.includes(LAPTOP));
});

test("the platform's roles and the participants' roles never share a name", () => {
  const platform = platformPolicy(["internal", "external"]).roles.map(r => r.name);
  assert.deepEqual(roles.filter(r => platform.includes(r.name)), []);
});

test("every binding names a role that exists, once", () => {
  const names = roles.map(r => r.name);
  assert.equal(new Set(names).size, names.length);
  for (const b of bindings) assert.ok(names.includes(b.role), b.role);
});

test("Alice's laptop may call the helper and nothing else", () => {
  const own = roles.filter(r => members(r).includes(LAPTOP));
  assert.deepEqual(own.flatMap(r => r.allowed_services ?? []), ["a2a://helper"]);
});

test("two programs on one machine have separate permissions", () => {
  const n: Network = { ...network, alice_browser: { is: "client", runsOn: "Alice's laptop", about: "Another program.", peerId: "another" } };
  const { bindings: all } = meshPolicy(n) as { bindings: Binding[] };
  assert.deepEqual(all.filter(b => b.members.includes("node:another")), []);
});

test("mistakes in the description stop the deployment", () => {
  const { helper, alice_laptop, models } = network;
  const broken = (n: Network) => () => meshPolicy(n);
  assert.throws(broken({ ...network, helper: withMail.helper! }), /mailboxes need a mail service/);
  assert.throws(broken({ helper }), /models is not a model provider/);
  assert.throws(broken({ alice_laptop, models }), /helper: not on the network/);
  assert.throws(broken({ ...network, models: { ...models, canCall: ["alice_laptop"] } }), /a client cannot be called/);
  assert.throws(broken({ ...network, second: alice_laptop }), /peer ID of two clients/);
  assert.throws(broken({ ...network, "bad-name": helper }), /not a valid name/);
  assert.throws(broken({ ...network, helper: withMail.helper!, second: withMail.helper!, mail }), /used by two agents/);
  assert.throws(broken({ ...network, mail, mail2: mail }), /only one mail service/);
});

test("an agent without a mailbox gets no mail, and agents may call each other", () => {
  const { helper } = network;
  if (helper.is !== "agent") throw Error("unreachable");
  const n: Network = { ...withMail, second: { ...helper, canCall: ["helper"] } };
  assert.deepEqual(calls(n).filter(c => c.to === "second"), []);
  assert.deepEqual(calls(n).filter(c => c.from === "second").map(c => c.to).sort(), ["helper", "models"]);
});

test("a mailbox lets the mail service call its agent", () => {
  assert.deepEqual(mailboxes(withMail), [{ ...mailbox, agent: "helper" }]);
  assert.deepEqual(calls(withMail).filter(c => c.from === "mail"), [{ from: "mail", to: "helper" }]);
});
