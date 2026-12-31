import * as pulumi from "@pulumi/pulumi";
import { strict as assert } from "node:assert";

export type Created = { type: string; name: string; inputs: any };
export const SECRET = "kubernetes:core/v1:Secret";

const SECRET_SIGNATURE = "4dabf18193072939515e22adb298388d";
const plain = (value: any): any =>
  Array.isArray(value) ? value.map(plain)
  : value === null || typeof value !== "object" ? value
  : SECRET_SIGNATURE in value ? plain(value.value)
  : Object.fromEntries(Object.entries(value).map(([key, v]) => [key, plain(v)]));

/**
 * What a program creates, without a cluster. Secrets that it reads hold `existing`, and generated
 * passwords begin with `password`.
 */
export async function created(program: () => void, existing: Record<string, string> = {}, password = "first"): Promise<Created[]> {
  const all: Created[] = [];
  pulumi.runtime.setAllConfig({ "cluster:context": "example", "cluster:apiServers": '["192.0.2.0/24"]' });
  await pulumi.runtime.setMocks({
    call: () => ({}),
    newResource({ type, name, inputs, id }) {
      if (id) return { id, state: { data: Object.fromEntries(Object.entries(existing).map(([k, v]) => [k, Buffer.from(v).toString("base64")])) } };
      all.push({ type, name, inputs: plain(inputs) });
      const generated = { result: `${password}-${name}`, base64: Buffer.from("0123456789abcdef").toString("base64") };
      return { id: name, state: { ...inputs, metadata: { name, ...inputs.metadata }, ...generated } };
    },
  });
  await pulumi.runtime.runInPulumiStack(async () => program());
  await pulumi.runtime.disconnect();
  return all;
}

export const find = (all: Created[], type: string, name: string) => {
  const found = all.find(r => r.type === type && r.name === name);
  assert.ok(found, `${type} ${name}`);
  return found.inputs;
};
