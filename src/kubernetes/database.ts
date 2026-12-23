import type * as k8s from "@pulumi/kubernetes";
import type { Access } from "./access";

/** A PostgreSQL database for one program, wherever it runs. */
export type Database = {
  /** What the program's Pods need in order to reach it. */
  readonly access: Access;
  /** Creates a Secret with the connection string in `dsn` and the server's CA in `ca.crt`. */
  connect(namespace: k8s.core.v1.Namespace): k8s.core.v1.Secret;
};

/** Mounts that Secret for clients that read a DSN file and PGSSLROOTCERT. */
export const databaseMount = { name: "database", mountPath: "/var/run/postgres", readOnly: true };
export const databaseEnv = { name: "PGSSLROOTCERT", value: "/var/run/postgres/ca.crt" };
export const databaseVolume = (secret: k8s.core.v1.Secret) => ({
  name: "database",
  secret: { secretName: secret.metadata.name, defaultMode: 0o440 },
});
