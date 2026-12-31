import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { a2aAgent } from "../src/agent";
import type { Network } from "../src/language";
import { deployParticipants } from "../src/participants";
import { created } from "./created";
import { body, close, listen, startMesh } from "./mesh";

const runs = a2aAgent("registry.example.org/agent:1.0.0");
const network: Network = {
  helper: {
    is: "agent", runsOn: "cluster", runs, about: "Uses what is outside.",
    model: { from: "gpu", name: "example/model" }, canCall: ["office_files", "partner"],
  },
  stranger: { is: "agent", runsOn: "cluster", runs, about: "May use the model only.", model: { from: "gpu", name: "example/model" } },
  gpu: { is: "model provider", runsOn: "GPU server", peerId: "peer-id-of-gpu", api: "openai", about: "A model." },
  gpu_large: { is: "model provider", runsOn: "GPU server", peerId: "peer-id-of-gpu", api: "openai", about: "Another model on the same node." },
  office_files: { is: "tool", runsOn: "Office server", peerId: "peer-id-of-office-files", about: "Files." },
  partner: { is: "agent", runsOn: "Partner's server", peerId: "peer-id-of-partner", about: "An agent with a model of its own.", canCall: ["helper"] },
  analyst: { is: "agent", runsOn: "cluster", runs, about: "Uses the other model.", model: { from: "gpu_large", name: "example/large" } },
};

test("nothing is deployed for participants outside the cluster", async () => {
  const namespaces = (await created(() => { deployParticipants(network); })).filter(r => r.type === "kubernetes:core/v1:Namespace");
  assert.deepEqual(namespaces.map(r => r.name).sort(), ["analyst", "helper", "stranger"]);
});

// Answers with the path it was called at, which is enough to tell that a call arrived.
const server = createServer(async (req, res) => { await body(req); res.end(`${req.method} ${req.url}`); });
let mesh: Awaited<ReturnType<typeof startMesh>>;
before(async () => {
  const target_url = await listen(server);
  mesh = await startMesh(network, {
    gpu: ["gpu", "gpu-large", "not-in-the-network"].map(name => ({ type: "inference", name, target_url: `${target_url}/${name}` })),
    office_files: [{ type: "mcp", name: "office-files", target_url: `${target_url}/mcp` }],
    partner: [{ type: "a2a", name: "partner", target_url }],
    helper: [{ type: "a2a", name: "helper", target_url }],
    stranger: [],
    analyst: [],
  });
}, { timeout: 60_000 });
after(async () => {
  await mesh?.stop();
  close(server);
});

const call = async (from: string, to: string, path: string) => {
  const response = await mesh.call(from, to, path, { body: "{}" });
  const text = (await body(response)).toString();
  return response.statusCode === 200 ? text : response.statusCode;
};

test("an agent in the cluster calls a tool, a model and an agent outside it", async () => {
  assert.equal(await call("helper", "office_files", ""), "POST /mcp");
  assert.equal(await call("helper", "gpu", "/v1/chat/completions"), "POST /gpu/v1/chat/completions");
  assert.equal(await call("helper", "partner", "/"), "POST /");
});

test("an agent outside calls one in the cluster, and only that one", async () => {
  assert.equal(await call("partner", "helper", "/"), "POST /");
  assert.equal(await call("partner", "office_files", ""), 403);
});

test("two model providers share a node, and a caller of one may not use the other", async () => {
  const chat = "/v1/chat/completions";
  assert.equal(await call("analyst", "gpu_large", chat), `POST /gpu-large${chat}`);
  assert.equal(await call("analyst", "gpu", chat), 403);
  assert.equal(await call("helper", "gpu_large", chat), 403);
});

test("a node publishes only the names that the network gives it", async () => {
  const found = async (name: string) => {
    const response = await mesh.ask("helper", `/mesh/service/discover?type=inference&name=${name}&timeout=2s`, { method: "GET" });
    return JSON.parse((await body(response)).toString()).map((service: any) => service.srv_name);
  };
  assert.deepEqual(await found("gpu-large"), ["gpu-large"]);
  assert.deepEqual(await found("not-in-the-network"), []);
});

test("whoever does not list a participant outside is refused there too", async () => {
  assert.equal(await call("stranger", "office_files", ""), 403);
  assert.equal(await call("stranger", "partner", "/"), 403);
  assert.equal(await call("stranger", "gpu", "/v1/models"), 403);
});
