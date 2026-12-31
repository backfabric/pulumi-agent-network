import { type ChildProcess, execFile, spawn } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { meshAddress, resourceName } from "../src/connections";
import type { Network, Participant } from "../src/language";
import { meshPolicy } from "../src/policy";
import { type Created, find } from "./created";

/** The services that a participant's node publishes. */
export const services = (created: Created[], name: string): { name: string; target_url: string; target_auth_path?: string }[] =>
  JSON.parse(find(created, "kubernetes:core/v1:ConfigMap", `${name}-mesh`).data["agentmesh-node.yaml"]).services;

/** Serves on a free port and returns the URL. */
export const listen = (server: Server) => new Promise<string>(resolve =>
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

export const close = (server: Server) => {
  server.closeAllConnections();
  server.close();
};

export const body = async (message: IncomingMessage) => Buffer.concat(await message.toArray());

/**
 * A real Mesh on this machine with the policy that follows from the network. `publish` lists the
 * participants to start, in order, and the services of each one's node. Those outside the cluster join
 * with an invitation, and get the peer ID that their node then has.
 */
export async function startMesh(network: Network, publish: Record<string, object[]>) {
  const work = mkdtempSync(join(tmpdir(), "mesh-"));
  const file = (name: string, content: string) => { writeFileSync(join(work, name), content); return join(work, name); };
  const running: ChildProcess[] = [];
  let logs = "";

  // Identifies programs the way Kubernetes does: with signed tokens, and public keys to check them.
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const identities = createServer((req, res) => res.setHeader("content-type", "application/json").end(JSON.stringify(
    req.url === "/keys"
      ? { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "example", alg: "RS256", use: "sig" }] }
      : { issuer, jwks_uri: `${issuer}/keys`, id_token_signing_alg_values_supported: ["RS256"] },
  )));
  const issuer = await listen(identities);
  const token = (name: string) => {
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: issuer, aud: "agentmesh-audience", sub: `system:serviceaccount:${name}:${name}-mesh`, iat: now, exp: now + 3600 };
    const unsigned = [{ alg: "RS256", kid: "example" }, claims].map(part => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
    return `${unsigned}.${sign("RSA-SHA256", Buffer.from(unsigned), privateKey).toString("base64url")}`;
  };

  /** Starts a Mesh program and returns what `ready` captures in its output. */
  const start = (program: string, args: string[], ready: RegExp) => {
    const child = spawn(program, args, { cwd: work, stdio: ["ignore", "pipe", "pipe"] });
    running.push(child);
    return new Promise<string>((resolve, reject) => {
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
  };

  const end = async (child: ChildProcess) => {
    if (child.exitCode !== null) return;
    const ended = new Promise(resolve => child.once("exit", resolve));
    child.kill("SIGKILL");
    await ended;
  };
  const stop = async () => {
    await Promise.all(running.map(end));
    close(identities);
    rmSync(work, { recursive: true, force: true });
  };

  const configure = (name: string, services: object[]) => `--config=${file(`${name}.yaml`, JSON.stringify({ version: "v1alpha1", services }))}`;
  /** Starts a participant's node and returns its peer ID. */
  const run = (name: string, args: string[]) => start("agentmesh-node", [
    "run", `--control-plane=${hub}`, `--data-dir=${name}`, "--bind-addr=", `--socket-path=${join(work, `${name}.sock`)}`,
    "--operator-socket-path=", "--allow-loopback", "--listen=/ip4/127.0.0.1/tcp/0", ...args,
  ], /^PeerID:\s+(\S+)/);

  const peers: Record<string, string> = {};
  let hub: string;
  let admin: string;
  const tell = async (path: string, body: object) => {
    const response = await fetch(hub + path, {
      method: "POST", headers: { authorization: `Bearer ${admin}`, "content-type": "application/json" }, body: JSON.stringify(body),
    });
    if (!response.ok) throw Error(`${path}: ${await response.text()}`);
    return response.json() as Promise<any>;
  };
  /** Joins with an invitation, as a program outside the cluster does, and returns the peer ID. */
  const enroll = async (name: string, invitation: string) => {
    await promisify(execFile)("agentmesh-node", [
      "join", hub, `--data-dir=${name}`, `--bootstrap-token-path=${file(`${name}.invitation`, invitation)}`, "--allow-loopback",
    ], { cwd: work });
    return run(name, []);
  };
  try {
    const routersOnly = { roles: [{ name: "mesh:role:router" }], bindings: [] };
    hub = await start("agentmesh-one", [
      "--bind-address=127.0.0.1", "--data-dir=hub", `--policy-file=${file("policy.json", JSON.stringify(routersOnly))}`, `--workload-issuer=${issuer}`,
    ], /^API URL:\s+(\S+)/);
    admin = readFileSync(join(work, "hub/admin-token"), "utf8").trim();
    const outside = Object.keys(publish).filter(name => network[name]!.peerId !== undefined);
    for (const participant of outside) {
      const name = resourceName(participant);
      peers[participant] = await enroll(name, (await tell("/admin/bootstrap-tokens", { role: "mesh:role:node" })).token);
      await end(running.pop()!); // It starts again below, with its services.
      const { peerId } = network[participant]!;
      network = Object.fromEntries(Object.entries(network).map(([name, p]) => {
        if (p.peerId !== peerId) return [name, p];
        peers[name] = peers[participant]!; // Also those that share the node.
        return [name, { ...p, peerId: peers[name] } as Participant];
      }));
    }
    // The policy as it is, but for the issuer.
    const policy = JSON.parse(JSON.stringify(meshPolicy(network)).replaceAll("https://kubernetes.default.svc.cluster.local", issuer));
    await tell("/policies", { ...policy, roles: [...routersOnly.roles, ...policy.roles] });
    for (const [participant, services] of Object.entries(publish)) {
      const name = resourceName(participant);
      peers[participant] = await run(name, [
        configure(name, services), ...(outside.includes(participant) ? [] : [`--jwt-path=${file(`${name}.jwt`, token(name))}`]),
      ]);
    }
  } catch (error) {
    await stop();
    throw error;
  }

  /** Sends a request to a participant's own node. */
  const ask = (from: string, path: string, { method = "POST", headers = {}, body = "" as string | Buffer } = {}) =>
    new Promise<IncomingMessage>((resolve, reject) => request({
      socketPath: join(work, `${resourceName(from)}.sock`), method, path,
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), ...headers },
    }, resolve).on("error", reject).end(body));

  return {
    ask,
    hub,
    admin,
    join: enroll,
    /** Calls another participant through the Mesh. */
    call: (from: string, to: string, path: string, options?: Parameters<typeof ask>[2]) =>
      ask(from, `/mesh/${peers[to]}/${meshAddress(to, network[to]!).replace("://", "/")}${path}`, options),
    /** Everything the Mesh programs have written so far. */
    logs: () => logs,
    stop,
  };
}
