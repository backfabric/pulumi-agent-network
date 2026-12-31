import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { a2aAgent } from "../src/agent";
import type { Network } from "../src/language";
import { modelApi } from "../src/model-api";
import { deployParticipants } from "../src/participants";
import { created, find } from "./created";
import { body, close, listen, services, startMesh } from "./mesh";

const KEY = "sk-ant-oat01-example";
const network: Network = {
  helper: {
    is: "agent", runsOn: "cluster", runs: a2aAgent("registry.example.org/agent:1.0.0"), about: "Calls both.",
    model: { from: "claude", name: "example/model" }, canCall: ["models"],
  },
  models: {
    is: "model provider", runsOn: "cluster", api: "openai", about: "Needs no key.",
    runs: modelApi({ url: "http://192.0.2.10:8000", reachableAt: { cidr: "192.0.2.10/32", port: 8000 } }),
  },
  claude: {
    is: "model provider", runsOn: "cluster", api: "anthropic", about: "Needs a key.",
    runs: modelApi({ url: "https://api.anthropic.com", key: { secret: "claude", field: "token" } }),
  },
};

// --- What is deployed -------------------------------------------------------------------------------

const deployed = created(() => { deployParticipants(network); });

test("a provider is one Mesh node, which reads the key from the Secret that the description names", async () => {
  const { containers, volumes } = find(await deployed, "kubernetes:apps/v1:Deployment", "claude-mesh").spec.template.spec;
  assert.deepEqual(containers.map((c: any) => c.name), ["agentmesh-node"]);
  assert.deepEqual(volumes.find((v: any) => v.name === "key").secret.items, [{ key: "token", path: "key" }]);
  assert.equal(volumes.find((v: any) => v.name === "key").secret.secretName, "claude");
});

test("a provider reaches the given address, or public addresses on port 443", async () => {
  const egress = async (name: string) => find(await deployed, "kubernetes:networking.k8s.io/v1:NetworkPolicy", name).spec.egress;
  assert.deepEqual(await egress("models-model-api"), [{ to: [{ ipBlock: { cidr: "192.0.2.10/32" } }], ports: [{ protocol: "TCP", port: 8000 }] }]);
  const [rule] = await egress("claude-internet");
  assert.equal(rule.to[0].ipBlock.cidr, "0.0.0.0/0");
  assert.deepEqual(rule.ports, [{ protocol: "TCP", port: 443 }]);
});

test("an agent learns which API its provider speaks", async () => {
  const { containers } = find(await deployed, "kubernetes:apps/v1:Deployment", "helper-mesh").spec.template.spec;
  const { env } = containers.find((c: any) => c.name === "agent");
  assert.equal(env.find((e: any) => e.name === "AGENT_MODEL_API").value, "anthropic");
});

test("a URL that ends in /v1 is refused", async () => {
  const run = modelApi({ url: "https://api.example.com/v1" });
  assert.throws(() => run({ name: "models", participant: network.models as any, network, policy: undefined as any }), /leave \/v1 out/);
});

// --- Calls through a real Mesh to a fake API ----------------------------------------------------------

const received: { path: string; headers: IncomingHttpHeaders }[] = [];
let finishAnswer: () => void;
const api = createServer(async (req, res) => {
  received.push({ path: req.url!, headers: req.headers });
  if ((await body(req)).includes("stream")) {
    res.setHeader("content-type", "text/event-stream").write("data: first\n\n");
    finishAnswer = () => res.end("data: last\n\n");
  } else {
    res.setHeader("content-type", "application/json").end('{"answer":42}');
  }
});

const work = mkdtempSync(join(tmpdir(), "key-"));
let mesh: Awaited<ReturnType<typeof startMesh>>;
before(async () => {
  const url = await listen(api);
  const key = join(work, "key");
  writeFileSync(key, `${KEY}\n`);
  // What each node publishes as it is, but for the addresses.
  const at = async (name: string) => services(await deployed, name).map(service =>
    ({ ...service, target_url: url, ...(service.target_auth_path && { target_auth_path: key }) }));
  mesh = await startMesh(network, { models: await at("models"), claude: await at("claude"), helper: [] });
}, { timeout: 60_000 });
after(async () => {
  await mesh?.stop();
  close(api);
  rmSync(work, { recursive: true, force: true });
});

/** What the helper gets when it calls a provider. */
const call = (provider: string, path: string, options?: Parameters<typeof mesh.ask>[2]) =>
  mesh.call("helper", provider, path, { body: options?.method === "GET" ? "" : "{}", ...options });
const text = async (response: IncomingMessage) => (await body(response)).toString();

test("a provider without a key passes calls on without one", async () => {
  for (const path of ["/v1/chat/completions", "/v1/responses", "/v1/embeddings"]) {
    const response = await call("models", path);
    assert.equal(response.statusCode, 200, path);
    assert.equal(await text(response), '{"answer":42}');
    assert.equal(received.at(-1)!.path, path);
    assert.equal(received.at(-1)!.headers.authorization, undefined);
  }
});

test("a provider adds its key, whatever the caller sends, and the caller never sees it", async () => {
  for (const path of ["/v1/messages", "/v1/messages/count_tokens"]) {
    const response = await call("claude", path, { headers: { authorization: "Bearer forged", "anthropic-version": "2023-06-01" } });
    const answer = await text(response);
    assert.equal(response.statusCode, 200, answer);
    assert.equal(received.at(-1)!.path, path);
    assert.equal(received.at(-1)!.headers.authorization, `Bearer ${KEY}`);
    assert.equal(received.at(-1)!.headers["anthropic-version"], "2023-06-01");
    assert.ok(!(answer + JSON.stringify(response.rawHeaders)).includes(KEY));
  }
  assert.ok(!mesh.logs().includes(KEY));
});

test("every other path and method is refused before it reaches the API", async () => {
  const before = received.length;
  for (const [provider, path, method] of [
    ["claude", "/v1/chat/completions", "POST"], ["claude", "/v1/messages/batches", "POST"], ["claude", "/v1/messages", "GET"],
    ["models", "/v1/messages", "POST"], ["models", "/v1/files", "POST"],
  ] as const) {
    const response = await call(provider, path, { method });
    assert.equal(response.statusCode, 403, `${method} ${provider}${path}`);
    response.resume();
  }
  assert.equal(received.length, before);
});

test("an answer arrives piece by piece", async () => {
  const response = await call("claude", "/v1/messages", { body: '{"stream":true}' });
  const pieces = response[Symbol.asyncIterator]();
  assert.equal(String((await pieces.next()).value), "data: first\n\n");
  finishAnswer();
  assert.equal(String((await pieces.next()).value), "data: last\n\n");
});
