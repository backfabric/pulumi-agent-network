import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import * as random from "@pulumi/random";
import { createHash, createHmac, pbkdf2Sync } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Access, allow, dns, pods, tcp } from "./kubernetes/access";
import { existingSecret, provider } from "./kubernetes/cluster";
import type { Database } from "./kubernetes/database";
import { restricted, restrictedPod } from "./kubernetes/pods";

/**
 * A PostgreSQL server that already runs, wherever that is. `database(id)` gives a program its own
 * database and login there; removing it from the code keeps the data.
 */
export function existingPostgres({ adminSecret, reachableAt }: {
  /**
   * A Secret with the connection string of an admin user in `url` and, optionally, the server's CA
   * in `ca.crt`. The user needs CREATEDB and CREATEROLE, not superuser rights.
   */
  adminSecret: { namespace: string; name: string };
  /** Where NetworkPolicies let traffic out to. `port` is the one the server itself listens on. */
  reachableAt: { port: number } & ({ namespace: string; podLabels: Record<string, string> } | { cidr: string });
}) {
  const access: Access = {
    name: "postgres",
    egress: [{
      to: ["cidr" in reachableAt
        ? { ipBlock: { cidr: reachableAt.cidr } }
        : pods(reachableAt.podLabels, reachableAt.namespace)],
      ports: tcp(reachableAt.port),
    }],
  };
  const secretName = `${adminSecret.namespace}/${adminSecret.name}`;
  const server = existingSecret(adminSecret, { url: "postgresql://admin:example@postgres.example.com:5432/postgres" })
    .apply(({ url, "ca.crt": ca }) => ({ ...parse(url, secretName), ca }));

  // The Jobs below run beside the admin Secret, in a namespace that may deny all traffic.
  const jobTraffic = new k8s.networking.v1.NetworkPolicy(`${adminSecret.namespace}-${adminSecret.name}-jobs`, {
    metadata: { namespace: adminSecret.namespace },
    spec: { podSelector: { matchLabels: allow(access) }, policyTypes: ["Egress"], egress: [dns, ...access.egress] },
  }, { provider: provider() });

  const database = (id: string): Database => ({
    access,
    connect(namespace) {
      const name = id.replaceAll("-", "_");
      const options = { provider: provider(), parent: namespace };
      const password = new random.RandomPassword(`${id}-postgres`, { length: 40, special: false }, { parent: namespace });
      const salt = new random.RandomBytes(`${id}-postgres-salt`, { length: 16 }, { parent: namespace });

      // Whatever changes in here gives the Secret a new name, and that runs the Job again.
      const input = new k8s.core.v1.Secret(`${id}-postgres-job`, {
        metadata: { namespace: adminSecret.namespace },
        stringData: {
          "create-database.sh": readFileSync(join(__dirname, "../files/create-database.sh"), "utf8"),
          verifier: pulumi.all([password.result, salt.base64]).apply(([p, s]) => scramVerifier(p, s)),
          server: server.host,
        },
      }, options);
      const created = new k8s.batch.v1.Job(`${id}-postgres`, {
        metadata: { namespace: adminSecret.namespace },
        spec: {
          backoffLimit: 3,
          activeDeadlineSeconds: 300,
          template: {
            metadata: { labels: { "app.kubernetes.io/name": "create-database", ...allow(access) } },
            spec: {
              ...restrictedPod,
              restartPolicy: "Never",
              containers: [{
                name: "create-database",
                image: "docker.io/library/postgres:18-alpine@sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5",
                command: ["sh", "/job/create-database.sh", name, "/admin", "/job/verifier"],
                securityContext: restricted,
                resources: { requests: { cpu: "50m", memory: "32Mi" }, limits: { memory: "128Mi" } },
                volumeMounts: [
                  { name: "job", mountPath: "/job", readOnly: true },
                  { name: "admin", mountPath: "/admin", readOnly: true },
                ],
              }],
              volumes: [
                { name: "job", secret: { secretName: input.metadata.name, defaultMode: 0o440 } },
                { name: "admin", secret: { secretName: adminSecret.name, defaultMode: 0o440 } },
              ],
            },
          },
        },
      }, { ...options, dependsOn: jobTraffic });

      return new k8s.core.v1.Secret(`${id}-postgres`, {
        metadata: { namespace: namespace.metadata.name },
        stringData: pulumi.all([server, password.result]).apply(([{ host, sslmode, ca }, p]) => {
          // Without a CA, an empty `sslrootcert` overrules PGSSLROOTCERT, which would name a missing file.
          const query = ca ? "sslmode=verify-full" : `${sslmode ? `sslmode=${sslmode}&` : ""}sslrootcert=`;
          return { dsn: `postgresql://${name}:${p}@${host}/${name}?${query}`, ...(ca && { "ca.crt": ca }) };
        }),
      }, { ...options, dependsOn: created });
    },
  });
  return { database };
}

/** What programs may know of the admin's connection string. Errors never quote it. */
function parse(url: string | undefined, secretName: string) {
  try {
    decodeURIComponent(url!); // psql would print a malformed one.
    const { protocol, username, hostname, host, searchParams } = new URL(url!);
    if (/^postgres(ql)?:$/.test(protocol) && username && hostname) return { host, sslmode: searchParams.get("sslmode") };
  } catch { /* Its message may contain the password. */ }
  throw Error(`Secret ${secretName}: \`url\` must look like postgresql://USER:PASSWORD@HOST:PORT/DATABASE, with special characters percent-encoded`);
}

/** The form in which PostgreSQL keeps a password (RFC 5803). It cannot be used to log in. */
function scramVerifier(password: string, salt: string) {
  const ITERATIONS = 4096;
  const salted = pbkdf2Sync(password, Buffer.from(salt, "base64"), ITERATIONS, 32, "sha256");
  const key = (name: string) => createHmac("sha256", salted).update(name).digest();
  const storedKey = createHash("sha256").update(key("Client Key")).digest("base64");
  return `SCRAM-SHA-256$${ITERATIONS}:${salt}$${storedKey}:${key("Server Key").toString("base64")}`;
}
