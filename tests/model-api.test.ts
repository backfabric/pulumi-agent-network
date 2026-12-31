import { strict as assert } from "node:assert";
import { type ChildProcess, spawn } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type IncomingMessage, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { after, before, test } from "node:test";
import { a2aAgent } from "../src/agent";
import type { Network } from "../src/language";
import { modelApi } from "../src/model-api";
import { deployParticipants } from "../src/participants";
import { meshPolicy } from "../src/policy";
import { created, find } from "./created";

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
const nodeConfig = async (name: string) => JSON.parse(find(await deployed, "kubernetes:core/v1:ConfigMap", `${name}-mesh`).data["agentmesh-node.yaml"]);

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

const work = mkdtempSync(join(tmpdir(), "mesh-"));
const file = (name: string, content: string) => { writeFileSync(join(work, name), content); return join(work, name); };
const running: ChildProcess[] = [];
let logs = "";
const peers: Record<string, string> = {};

const received: { path: string; headers: IncomingHttpHeaders }[] = [];
let finishAnswer: () => void;
const api = createServer((req, res) => {
  received.push({ path: req.url!, headers: req.headers });
  let body = "";
  req.on("data", chunk => body += chunk).on("end", () => {
    if (body.includes("stream")) {
      res.setHeader("content-type", "text/event-stream").write("data: first\n\n");
      finishAnswer = () => res.end("data: last\n\n");
    } else {
      res.setHeader("content-type", "application/json").end('{"answer":42}');
    }
  });
});

/** Identifies programs the way Kubernetes does: with signed tokens, and public keys to check them. */
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const base64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
let issuer: string;
const identities = createServer((req, res) => res.setHeader("content-type", "application/json").end(JSON.stringify(
  req.url === "/keys"
    ? { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "example", alg: "RS256", use: "sig" }] }
    : { issuer, jwks_uri: `${issuer}/keys`, id_token_signing_alg_values_supported: ["RS256"] },
)));
function token(name: string) {
  const now = Math.floor(Date.now() / 1000);
  const sub = `system:serviceaccount:${name}:${name}-mesh`;
  const unsigned = `${base64({ alg: "RS256", kid: "example" })}.${base64({ iss: issuer, aud: "agentmesh-audience", sub, iat: now, exp: now + 3600 })}`;
  return `${unsigned}.${sign("RSA-SHA256", Buffer.from(unsigned), privateKey).toString("base64url")}`;
}

const listen = (server: ReturnType<typeof createServer>) => new Promise<string>(resolve =>
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

/** Starts a Mesh program and returns what `ready` captures in its output. */
function start(program: string, args: string[], ready: RegExp): Promise<string> {
  const child = spawn(program, args, { cwd: work, stdio: ["ignore", "pipe", "pipe"] });
  running.push(child);
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", code => reject(Error(`${program} ended with ${code}\n${logs}`)));
    for (const output of [child.stdout!, child.stderr!]) {
      createInterface(output).on("line", line => {
        logs += `${line}\n`;
        const found = line.match(ready)?.[1];
        if (found) resolve(found);
      });
    }
  });
}

/** What the helper gets when it calls a provider through its own node. */
const call = (provider: string, path: string, { method = "POST", headers = {}, body = "{}" } = {}) =>
  new Promise<IncomingMessage>((resolve, reject) => request({
    socketPath: join(work, "helper.sock"), method, path: `/mesh/${peers[provider]}/inference/${provider}${path}`,
    headers: { "content-type": "application/json", "content-length": method === "POST" ? body.length : 0, ...headers },
  }, resolve).on("error", reject).end(method === "POST" ? body : undefined));
const text = async (response: IncomingMessage) => Buffer.concat(await response.toArray()).toString();

before(async () => {
  const url = await listen(api);
  issuer = await listen(identities);
  // The policy as it is, but for the issuer.
  const policy = JSON.parse(JSON.stringify(meshPolicy(network)).replaceAll("https://kubernetes.default.svc.cluster.local", issuer));
  policy.roles.push({ name: "mesh:role:router" });
  const hub = await start("agentmesh-one", [
    "--bind-address=127.0.0.1", "--data-dir=hub", `--policy-file=${file("policy.json", JSON.stringify(policy))}`, `--workload-issuer=${issuer}`,
  ], /^API URL:\s+(\S+)/);

  for (const name of ["models", "claude", "helper"]) {
    // What each node publishes as it is, but for the addresses.
    const { services } = await nodeConfig(name);
    for (const service of services) {
      if (service.type === "inference") service.target_url = url;
      else delete service.target_auth_path;
      if (service.target_auth_path) service.target_auth_path = file("key", `${KEY}\n`);
    }
    peers[name] = await start("agentmesh-node", [
      "run", `--control-plane=${hub}`, `--data-dir=${name}`, `--config=${file(`${name}.yaml`, JSON.stringify({ version: "v1alpha1", services }))}`,
      `--jwt-path=${file(`${name}.jwt`, token(name))}`, "--bind-addr=", `--socket-path=${join(work, `${name}.sock`)}`, "--operator-socket-path=",
      "--allow-loopback", "--listen=/ip4/127.0.0.1/tcp/0",
    ], /^PeerID:\s+(\S+)/);
  }
}, { timeout: 60_000 });

after(async () => {
  await Promise.all(running.filter(child => child.exitCode === null).map(child => {
    const stopped = new Promise(resolve => child.once("exit", resolve));
    child.kill("SIGKILL");
    return stopped;
  }));
  for (const server of [api, identities]) {
    server.closeAllConnections();
    server.close();
  }
  rmSync(work, { recursive: true, force: true });
});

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
  assert.ok(!logs.includes(KEY));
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
