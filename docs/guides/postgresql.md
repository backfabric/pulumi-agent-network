---
title: "Your own PostgreSQL"
description: "A database per program on a server that you already have."
---

The Mesh keeps its state in PostgreSQL, and your own programs may keep theirs there too. `existingPostgres` uses a server that you already have:

```ts
const postgres = existingPostgres({
  adminSecret: { namespace: "postgres", name: "postgres-admin" },
  reachableAt: { namespace: "postgres", podLabels: { app: "postgres" }, port: 5432 },
});
deployAgentMesh({ database: postgres.database("agentmesh") });
```

The server may run in the cluster, on the host or in a cloud. `postgres.database(id)` gives one program a login and a database of its own, created by a Job inside the cluster. The program gets a Secret with its connection string in `dsn`, never the admin's.

## The admin user

It needs `CREATEDB` and `CREATEROLE`, not superuser rights:

```sql
CREATE ROLE network_admin LOGIN CREATEDB CREATEROLE PASSWORD '…';
```

## The Secret

`adminSecret` exists before `pulumi up`, which must be allowed to read it:

| Key | Value |
|---|---|
| `url` | `postgresql://USER:PASSWORD@HOST:PORT/DATABASE`, with special characters percent-encoded. The cluster's Pods must be able to reach HOST; programs get the same one |
| `ca.crt` | Optional: the CA that signed the server's certificate. With it, every connection uses `sslmode=verify-full`; without it, the `sslmode` of `url` |

The Job runs in the namespace of this Secret. Pulumi reads the Secret to learn the server's address, so its values are also in the Pulumi state, encrypted.

## Where it is

`reachableAt` is where NetworkPolicies let traffic out to: the labels of the server's Pods, or `{ cidr, port }` for a server elsewhere. `port` is the one the server itself listens on, even if a Service in front of it has another.

### Incoming traffic

If the server's namespace also restricts incoming traffic, let in Pods with the label `backfabric.dev/postgres: "true"` from any namespace; the Job and the programs have it.

## Good to know

### Removing a database

Removing a database from the code keeps the database, its data and its login.

### Changing a password

To change a password, run `pulumi up --replace URN` with the URN of the program's `RandomPassword`, such as `agentmesh-postgres`; `pulumi stack --show-urns` lists them.

### Who may connect

Only the program's own login and the admin user may connect to its database. Databases that were there before keep their rights, and PostgreSQL lets every login connect to those by default. To close one, its owner runs `REVOKE CONNECT ON DATABASE … FROM PUBLIC`.

### Passwords in logs

The server gets each password as a SCRAM verifier, so that its logs never contain one. A service that accepts only plain passwords in `ALTER ROLE` does not work.

## Without a server of your own

`…/postgres` runs PostgreSQL itself: three instances on three nodes.

```ts
const { cluster, ca } = deployPostgres();
deployAgentMesh({ database: database("agentmesh", { ca, dependsOn: [cluster] }) });
```
