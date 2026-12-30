import * as pulumi from "@pulumi/pulumi";
import { strict as assert } from "node:assert";
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { after, before, test } from "node:test";
import { deployAgentMesh } from "../src/agentmesh";
import { existingEntrance } from "../src/existing-entrance";
import { existingPostgres } from "../src/existing-postgres";
import { closedNamespace } from "../src/kubernetes/access";

// --- What the modules create, without a cluster ---------------------------------------------------

type Created = { type: string; name: string; inputs: any };
const SECRET = "kubernetes:core/v1:Secret";

const SECRET_SIGNATURE = "4dabf18193072939515e22adb298388d";
const plain = (value: any): any =>
  Array.isArray(value) ? value.map(plain)
  : value === null || typeof value !== "object" ? value
  : SECRET_SIGNATURE in value ? plain(value.value)
  : Object.fromEntries(Object.entries(value).map(([key, v]) => [key, plain(v)]));

/** Runs a program in which the admin Secret holds `admin` and generated passwords are `password`. */
async function created(program: () => void, admin: Record<string, string>, password = "first"): Promise<Created[]> {
  const all: Created[] = [];
  pulumi.runtime.setAllConfig({ "cluster:context": "example", "cluster:apiServers": '["192.0.2.0/24"]' });
  await pulumi.runtime.setMocks({
    call: () => ({}),
    newResource({ type, name, inputs, id }) {
      if (id) return { id, state: { data: Object.fromEntries(Object.entries(admin).map(([k, v]) => [k, Buffer.from(v).toString("base64")])) } };
      all.push({ type, name, inputs: plain(inputs) });
      const generated = { result: `${password}-${name}`, base64: Buffer.from("0123456789abcdef").toString("base64") };
      return { id: name, state: { ...inputs, metadata: { name, ...inputs.metadata }, ...generated } };
    },
  });
  await pulumi.runtime.runInPulumiStack(async () => program());
  await pulumi.runtime.disconnect();
  return all;
}

const postgres = () => existingPostgres({
  adminSecret: { namespace: "postgres", name: "postgres-admin" },
  reachableAt: { namespace: "postgres", podLabels: { app: "postgres" }, port: 5432 },
});
const find = (all: Created[], type: string, name: string) => {
  const found = all.find(r => r.type === type && r.name === name);
  assert.ok(found, `${type} ${name}`);
  return found.inputs;
};
const programSecret = async (admin: Record<string, string>) =>
  find(await created(() => { postgres().database("agentmesh").connect(closedNamespace("agentmesh")); }, admin), SECRET, "agentmesh-postgres").stringData;

test("a program's connection string keeps the sslmode and gives away nothing else about the admin", async () => {
  const url = "postgresql://admin:hidden@db.example.com:6432/main?sslmode=require&password=hidden&application_name=hidden";
  assert.deepEqual(await programSecret({ url }), {
    dsn: "postgresql://agentmesh:first-agentmesh-postgres@db.example.com:6432/agentmesh?sslmode=require&sslrootcert=",
  });
});

test("with a CA the server is always verified", async () => {
  assert.deepEqual(await programSecret({ url: "postgresql://admin:hidden@db.example.com/main?sslmode=disable", "ca.crt": "CA" }), {
    dsn: "postgresql://agentmesh:first-agentmesh-postgres@db.example.com/agentmesh?sslmode=verify-full",
    "ca.crt": "CA",
  });
});

test("an entrance with several CIDRs opens both ports to each of them", async () => {
  const cidrs = ["192.0.2.0/25", "192.0.2.128/25", "2001:db8::/32"];
  const all = await created(() => deployAgentMesh({
    database: postgres().database("agentmesh"),
    entrance: existingEntrance({ host: "mesh.example.com", allowFrom: cidrs }),
  }), { url: "postgresql://admin:hidden@db.example.com/main" });

  for (const [policy, port] of [["agentmesh-controller", 8080], ["agentmesh-router", 4501]] as const) {
    const [rule] = find(all, "kubernetes:networking.k8s.io/v1:NetworkPolicy", policy).spec.ingress;
    assert.deepEqual(rule.ports, [{ protocol: "TCP", port }]);
    assert.deepEqual(rule.from.flatMap((peer: any) => peer.ipBlock?.cidr ?? []), cidrs);
  }
  const [router] = find(all, "kubernetes:apps/v1:Deployment", "agentmesh-router-external").spec.template.spec.containers;
  assert.ok(router.args.some((arg: string) => arg.startsWith("--external-addr=") && arg.endsWith(",/dns4/mesh.example.com/tcp/4501")));

  const services = all.filter(r => r.type === "kubernetes:core/v1:Service");
  assert.deepEqual(services.map(r => r.name).sort(), ["agentmesh", "agentmesh-router-external", "agentmesh-router-internal"]);
  for (const { inputs } of services) assert.equal(inputs.spec.type ?? "ClusterIP", "ClusterIP");
});

// --- The Job's script against a real PostgreSQL ---------------------------------------------------

const work = mkdtempSync(join(tmpdir(), "existing-postgres-"));
let server: ChildProcess;
let port: number;
const urlOf = (user: string, password: string, database = "postgres") =>
  `postgresql://${user}:${password}@127.0.0.1:${port}/${database}?sslmode=disable`;
const sql = (url: string, statement: string) =>
  execFileSync("psql", ["-XqtA", "-v", "ON_ERROR_STOP=1", "-d", url, "-c", statement], { encoding: "utf8", stdio: "pipe" }).trim();
const superuser = (statement: string, database = "postgres") => sql(urlOf("root", "root", database), statement);

before(async () => {
  writeFileSync(join(work, "password"), "root");
  execFileSync("initdb", ["-D", join(work, "data"), "-U", "root", "-A", "scram-sha-256", `--pwfile=${join(work, "password")}`, "--no-locale", "-E", "UTF8"], { stdio: "pipe" });
  port = await new Promise<number>(resolve => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
  server = spawn("postgres", ["-D", join(work, "data"), "-h", "127.0.0.1", "-p", String(port), "-k", ""], { stdio: ["ignore", "ignore", "pipe"] });
  await new Promise<void>((resolve, reject) => {
    const log: string[] = [];
    server.once("exit", () => reject(Error(log.join("\n"))));
    createInterface(server.stderr!).on("line", line => {
      log.push(line);
      if (line.includes("ready to accept connections")) resolve();
    });
  });
  superuser("CREATE ROLE network_admin LOGIN CREATEDB CREATEROLE PASSWORD 'admin'");
}, { timeout: 60_000 });

after(async () => {
  if (server?.exitCode === null) {
    const stopped = new Promise(resolve => server.once("exit", resolve));
    server.kill("SIGINT");
    await stopped;
  }
  rmSync(work, { recursive: true, force: true });
});

/** Runs the Job for a database as the cluster would, with its Secrets as directories. Returns the program's DSN. */
async function runJob(id: string, { password = "first", admin = urlOf("network_admin", "admin") } = {}) {
  const all = await created(() => { postgres().database(id).connect(closedNamespace(id)); }, { url: admin }, password);
  const [container] = find(all, "kubernetes:batch/v1:Job", `${id}-postgres`).spec.template.spec.containers;
  const mounts: Record<string, Record<string, string>> = {
    "/admin": { url: admin },
    "/job": find(all, SECRET, `${id}-postgres-job`).stringData,
  };
  const root = mkdtempSync(join(work, "job-"));
  for (const [path, files] of Object.entries(mounts)) {
    mkdirSync(join(root, path));
    for (const [name, content] of Object.entries(files)) writeFileSync(join(root, path, name), content);
  }
  const [command, ...args] = container.command.map((arg: string) => /^\/(admin|job)/.test(arg) ? join(root, arg) : arg);
  const { status, stdout, stderr } = spawnSync(command, args, { encoding: "utf8" });
  return { status, output: stdout + stderr, dsn: find(all, SECRET, `${id}-postgres`).stringData.dsn as string };
}
const succeed = async (...args: Parameters<typeof runJob>) => {
  const { status, output, dsn } = await runJob(...args);
  assert.equal(status, 0, output);
  return dsn;
};

/** Everything the Job may change, passwords included. */
const state = () => superuser(`
  SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolcanlogin, rolpassword FROM pg_authid ORDER BY 1;
  SELECT datname, pg_get_userbyid(datdba), datacl FROM pg_database ORDER BY 1;
  SELECT roleid::regrole, member::regrole, admin_option FROM pg_auth_members ORDER BY 1, 2, 3`);

test("an admin without superuser rights creates two databases, and each role connects only to its own", async () => {
  assert.equal(superuser("SELECT rolsuper FROM pg_roles WHERE rolname = 'network_admin'"), "f");
  const one = await succeed("one");
  const two = await succeed("two-words");
  assert.equal(sql(one, "CREATE TABLE t (); SELECT current_user || ' in ' || current_database()"), "one in one");
  assert.equal(sql(two, "CREATE TABLE t (); SELECT current_user || ' in ' || current_database()"), "two_words in two_words");
  assert.throws(() => sql(one.replace("/one?", "/two_words?"), "SELECT 1"), /permission denied for database "two_words"/);
  assert.throws(() => sql(two.replace("/two_words?", "/one?"), "SELECT 1"), /permission denied for database "one"/);
});

test("a second run changes nothing", async () => {
  const dsn = await succeed("again");
  sql(dsn, "CREATE TABLE kept AS SELECT 42 AS answer");
  const first = state();
  assert.equal(await succeed("again"), dsn);
  assert.equal(state(), first);
  assert.equal(sql(dsn, "SELECT answer FROM kept"), "42");
});

test("a rotated password replaces the old one and keeps the data", async () => {
  const old = await succeed("rotated");
  sql(old, "CREATE TABLE kept AS SELECT 42 AS answer");
  const rotated = await succeed("rotated", { password: "second" });
  assert.notEqual(rotated, old);
  assert.equal(sql(rotated, "SELECT answer FROM kept"), "42");
  assert.throws(() => sql(old, "SELECT 1"), /password authentication failed/);
});

test("the admin user and databases of others are left alone", async () => {
  superuser("CREATE DATABASE foreign_data");
  const before = state();
  for (const id of ["network-admin", "foreign-data"]) {
    const { status, output } = await runJob(id);
    assert.equal(status, 1);
    assert.match(output, /belongs to somebody else/);
  }
  assert.equal(state(), before);
});

test("a refused admin password does not appear in the output", async () => {
  const { status, output } = await runJob("refused", { admin: urlOf("network_admin", "wrong-secret") });
  assert.notEqual(status, 0);
  assert.match(output, /password authentication failed/);
  assert.doesNotMatch(output, /wrong-secret/);
});
