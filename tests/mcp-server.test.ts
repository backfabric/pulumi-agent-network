import { strict as assert } from "node:assert";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { a2aAgent } from "../src/agent";
import type { Network } from "../src/language";
import { mcpServer } from "../src/mcp-server";
import { modelApi } from "../src/model-api";
import { deployParticipants } from "../src/participants";
import { created, find } from "./created";
import { body, close, listen, services, startMesh } from "./mesh";

const SECRET = "example-secret-value";
const runs = a2aAgent("registry.example.org/agent:1.0.0");
const model = { from: "models", name: "example/model" };
const network: Network = {
  helper: { is: "agent", runsOn: "cluster", runs, about: "Uses the files.", model, canCall: ["team_files", "stranger"] },
  stranger: { is: "agent", runsOn: "cluster", runs, about: "Has no tools.", model },
  models: { is: "model provider", runsOn: "cluster", runs: modelApi({ url: "https://api.example.com" }), about: "Models." },
  team_files: {
    is: "tool", runsOn: "cluster", about: "Keeps files.",
    runs: mcpServer({
      image: "registry.example.org/files:1.0.0", port: 8000, env: { BUCKET: "example" },
      secretEnv: { STORAGE_KEY: { secret: "files", field: "key" } }, access: { cidr: "192.0.2.20/32", port: 9000 },
    }),
  },
  chat: {
    is: "tool", runsOn: "cluster", about: "Passes on what arrives in a chat.", canCall: ["helper"],
    runs: mcpServer({ image: "registry.example.org/chat:1.0.0", port: 8000, path: "/" }),
  },
};

// --- What is deployed -------------------------------------------------------------------------------

const deployed = created(() => { deployParticipants(network); });
const podOf = async (name: string) => find(await deployed, "kubernetes:apps/v1:Deployment", `${name}-mesh`).spec.template.spec;

test("the server gets its settings, and its Secrets by name only", async () => {
  const [server] = (await podOf("team-files")).initContainers;
  assert.equal(server.restartPolicy, "Always");
  assert.deepEqual(server.env, [
    { name: "BUCKET", value: "example" },
    { name: "STORAGE_KEY", valueFrom: { secretKeyRef: { name: "files", key: "key" } } },
  ]);
});

test("a tool reaches the Mesh and what `access` names", async () => {
  const policies = (await deployed).filter(r => r.type.endsWith(":NetworkPolicy"));
  const of = (namespace: string) => policies.filter(r => r.inputs.metadata.namespace === namespace).map(r => r.name).sort();
  assert.deepEqual(of("chat"), ["chat-default", "chat-mesh"]);
  assert.deepEqual(of("team-files"), ["team-files-default", "team-files-mcp-server", "team-files-mesh"]);
  assert.deepEqual(policies.find(r => r.name === "team-files-mcp-server")!.inputs.spec.egress, [
    { to: [{ ipBlock: { cidr: "192.0.2.20/32" } }], ports: [{ protocol: "TCP", port: 9000 }] },
  ]);
});

test("only a tool that calls others gets the Mesh socket", async () => {
  const mounts = async (name: string) => (await podOf(name)).initContainers[0].volumeMounts.map((m: any) => m.name);
  assert.deepEqual(await mounts("chat"), ["tmp", "mesh-socket"]);
  assert.deepEqual(await mounts("team-files"), ["tmp"]);
});

test("a new Pod leaves the permissions of an agent's files alone", async () => {
  assert.equal((await podOf("helper")).securityContext.fsGroupChangePolicy, "OnRootMismatch");
});

test("an agent learns the names of its tools", async () => {
  const tools = async (name: string) => (await podOf(name)).containers.find((c: any) => c.name === "agent").env.find((e: any) => e.name === "AGENT_TOOLS").value;
  assert.equal(await tools("helper"), "team-files");
  assert.equal(await tools("stranger"), "");
});

// --- Calls through a real Mesh ------------------------------------------------------------------------

const digest = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** A small MCP server. It signs with its Secret, and takes files with PUT. */
const server = createServer(async (req, res) => {
  const received = await body(req);
  if (req.method === "PUT") return void res.end(digest(received));
  if (req.method !== "POST") return void res.writeHead(405).end();
  const { id, method, params } = JSON.parse(received.toString());
  if (id === undefined) return void res.writeHead(202).end();
  const result = {
    initialize: { protocolVersion: params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "files", version: "1.0.0" } },
    "tools/list": { tools: [{ name: "sign", description: "Signs a text", inputSchema: { type: "object", properties: { text: { type: "string" } } } }] },
    "tools/call": { content: [{ type: "text", text: digest(params?.arguments?.text + SECRET) }] },
  }[method as string];
  res.setHeader("content-type", "application/json").end(JSON.stringify({ jsonrpc: "2.0", id, result: result ?? {} }));
});
const agent = createServer(async (req, res) => { await body(req); res.end("received"); });

let mesh: Awaited<ReturnType<typeof startMesh>>;
before(async () => {
  const at = async (name: string, url: string) => services(await deployed, name).map(({ target_auth_path, ...service }) =>
    ({ ...service, target_url: url + new URL(service.target_url).pathname }));
  mesh = await startMesh(network, {
    team_files: await at("team-files", await listen(server)),
    helper: await at("helper", await listen(agent)),
    stranger: [],
    chat: [],
  });
}, { timeout: 60_000 });
after(async () => {
  await mesh?.stop();
  close(server);
  close(agent);
});

const rpc = (method: string, params: object = {}) => ({
  headers: { accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
});
const found = async (from: string) => {
  const response = await mesh.ask(from, "/mesh/service/discover?type=mcp", { method: "GET" });
  return JSON.parse((await body(response)).toString()).map((service: any) => service.srv_name);
};

test("a caller finds its tool, lists what it offers and calls it, and never sees its Secret", async () => {
  assert.deepEqual(await found("helper"), ["team-files"]);
  const list = JSON.parse((await body(await mesh.call("helper", "team_files", "", rpc("tools/list")))).toString());
  assert.deepEqual(list.result.tools.map((tool: any) => tool.name), ["sign"]);

  const response = await mesh.call("helper", "team_files", "", rpc("tools/call", { name: "sign", arguments: { text: "hello" } }));
  const answer = (await body(response)).toString();
  assert.equal(JSON.parse(answer).result.content[0].text, digest(`hello${SECRET}`));
  assert.ok(!(answer + JSON.stringify(response.rawHeaders) + mesh.logs()).includes(SECRET));
});

test("whoever does not list a tool neither finds nor reaches it", async () => {
  assert.deepEqual(await found("stranger"), []);
  for (const options of [rpc("tools/list"), rpc("tools/call", { name: "sign", arguments: {} }), { method: "PUT", body: "data" }]) {
    const response = await mesh.call("stranger", "team_files", "", options);
    assert.equal(response.statusCode, 403);
    response.resume();
  }
});

test("a tool takes a file of 20 MB with PUT", async () => {
  const file = randomBytes(20_000_000);
  const response = await mesh.call("helper", "team_files", "/upload", { method: "PUT", body: file, headers: { "content-type": "application/octet-stream" } });
  assert.equal((await body(response)).toString(), digest(file));
});

test("a tool with `canCall` brings an agent what arrives", async () => {
  assert.equal((await body(await mesh.call("chat", "helper", "/", { body: "{}" }))).toString(), "received");
  const refused = await mesh.call("chat", "stranger", "/", { body: "{}" });
  assert.equal(refused.statusCode, 403);
  refused.resume();
});
