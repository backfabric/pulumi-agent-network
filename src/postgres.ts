import * as k8s from "@pulumi/kubernetes";
import * as tls from "@pulumi/tls";
import * as pulumi from "@pulumi/pulumi";
import * as random from "@pulumi/random";
import { type Access, holders, networkPolicy, pods, tcp } from "./kubernetes/access";
import { kubeVersion, provider } from "./kubernetes/cluster";
import type { Database } from "./kubernetes/database";

/** Reaching the cluster below. */
const postgres: Access = {
  name: "postgres",
  egress: [{ to: [pods({ "cnpg.io/cluster": "postgres" }, "postgres")], ports: tcp(5432) }],
};

/** One PostgreSQL cluster for all programs. `ca` is the certificate authority its clients check. */
export function deployPostgres() {
  const operatorNamespace = new k8s.core.v1.Namespace("cnpg-system", { metadata: { name: "cnpg-system" } }, { provider: provider() });
  const operator = new k8s.helm.v4.Chart("cloudnative-pg", {
    chart: "cloudnative-pg",
    version: "0.30.0",
    repositoryOpts: { repo: "https://cloudnative-pg.github.io/charts" },
    namespace: operatorNamespace.metadata.name,
    kubeVersion: kubeVersion(),
  }, { provider: provider() });

  const namespace = new k8s.core.v1.Namespace("postgres", { metadata: { name: "postgres" } }, { provider: provider(), protect: true });

  // Clients verify the server against this CA. CloudNativePG would rotate its own CA every 90 days,
  // and every client would need the new one; this one lasts ten years.
  const TEN_YEARS = 10 * 365 * 24;
  const hosts = ["rw", "ro", "r"].flatMap(service =>
    ["", ".postgres", ".postgres.svc", ".postgres.svc.cluster.local"].map(suffix => `postgres-${service}${suffix}`));

  const caKey = new tls.PrivateKey("postgres-ca", { algorithm: "ECDSA", ecdsaCurve: "P256" });
  const ca = new tls.SelfSignedCert("postgres-ca", {
    privateKeyPem: caKey.privateKeyPem,
    subject: { commonName: "PostgreSQL CA" },
    isCaCertificate: true,
    validityPeriodHours: TEN_YEARS,
    allowedUses: ["cert_signing", "crl_signing"],
  });
  const serverKey = new tls.PrivateKey("postgres-server", { algorithm: "ECDSA", ecdsaCurve: "P256" });
  const serverRequest = new tls.CertRequest("postgres-server", {
    privateKeyPem: serverKey.privateKeyPem,
    subject: { commonName: "postgres-rw" },
    dnsNames: hosts,
  });
  const serverCert = new tls.LocallySignedCert("postgres-server", {
    certRequestPem: serverRequest.certRequestPem,
    caPrivateKeyPem: caKey.privateKeyPem,
    caCertPem: ca.certPem,
    validityPeriodHours: TEN_YEARS,
    allowedUses: ["digital_signature", "server_auth"],
  });
  const server = new k8s.core.v1.Secret("postgres-server", {
    metadata: { name: "postgres-server", namespace: namespace.metadata.name, labels: { "cnpg.io/reload": "true" } },
    type: "kubernetes.io/tls",
    stringData: { "ca.crt": ca.certPem, "tls.crt": serverCert.certPem, "tls.key": serverKey.privateKeyPem },
  }, { provider: provider(), parent: namespace });

  const storage = new k8s.storage.v1.StorageClass("postgres-local-retain", {
    metadata: { name: "postgres-local-retain" },
    provisioner: "rancher.io/local-path",
    reclaimPolicy: "Retain",
    volumeBindingMode: "WaitForFirstConsumer",
  }, { provider: provider() });

  networkPolicy(namespace, "postgres-ingress", {
    podSelector: { matchLabels: { "cnpg.io/cluster": "postgres" } },
    policyTypes: ["Ingress"],
    ingress: [
      { from: [pods({ "cnpg.io/cluster": "postgres" }), holders(postgres)], ports: tcp(5432) },
      { from: [pods({ "app.kubernetes.io/name": "cloudnative-pg" }, "cnpg-system")], ports: [...tcp(5432), ...tcp(8000)] },
    ],
  });

  // Three instances on three different nodes.
  const cluster = new k8s.apiextensions.CustomResource("postgres", {
    apiVersion: "postgresql.cnpg.io/v1",
    kind: "Cluster",
    metadata: {
      name: "postgres",
      namespace: namespace.metadata.name,
      annotations: { "pulumi.com/waitFor": "condition=Ready" },
    },
    spec: {
      instances: 3,
      imageName: "ghcr.io/cloudnative-pg/postgresql:18.6-standard-trixie@sha256:de572898499fab9406f0da51929da562f96f3be40ca79fafea8ec1a8d5b42065",
      certificates: { serverTLSSecret: server.metadata.name, serverCASecret: server.metadata.name },
      affinity: { podAntiAffinityType: "required", topologyKey: "kubernetes.io/hostname" },
      storage: { storageClass: storage.metadata.name, size: "8Gi" },
      resources: { requests: { cpu: "250m", memory: "512Mi" }, limits: { memory: "1Gi" } },
      postgresql: {
        // Passwords only over TLS; CloudNativePG appends a rule that would also allow plain connections.
        pg_hba: ["hostssl all all all scram-sha-256", "host all all all reject"],
        synchronous: { method: "any", number: 1, dataDurability: "required" },
      },
    },
  }, { provider: provider(), parent: namespace, dependsOn: operator, protect: true });

  return { cluster, ca: ca.certPem };
}

/**
 * A database with its own login on the cluster above. Removing it here keeps the data in PostgreSQL.
 * Pass the cluster in `dependsOn` when the same stack deploys it.
 */
export function database(
  id: string, { ca, dependsOn = [] }: { ca: pulumi.Input<string>; dependsOn?: pulumi.Resource[] },
): Database {
  return { access: postgres, connect: namespace => connect(id, namespace, ca, dependsOn) };
}

function connect(
  id: string, namespace: k8s.core.v1.Namespace, ca: pulumi.Input<string>, dependsOn: pulumi.Resource[],
) {
  const name = id.replaceAll("-", "_");
  const options = { provider: provider(), parent: namespace, dependsOn };
  const metadata = {
    name: id,
    namespace: "postgres",
    annotations: { "pulumi.com/waitFor": "jsonpath={.status.applied}=true" },
  };
  const cluster = { name: "postgres" };

  const password = new random.RandomPassword(`${id}-postgres`, { length: 40, special: false }, { parent: namespace });
  const login = new k8s.core.v1.Secret(`${id}-postgres-login`, {
    metadata: { name: `${id}-login`, namespace: "postgres", labels: { "cnpg.io/reload": "true" } },
    type: "kubernetes.io/basic-auth",
    stringData: { username: name, password: password.result },
  }, options);
  const role = new k8s.apiextensions.CustomResource(`${id}-postgres-role`, {
    apiVersion: "postgresql.cnpg.io/v1",
    kind: "DatabaseRole",
    metadata,
    spec: {
      cluster,
      name,
      login: true,
      passwordSecret: { name: login.metadata.name },
      databaseRoleReclaimPolicy: "retain",
    },
  }, options);
  const db = new k8s.apiextensions.CustomResource(`${id}-postgres-database`, {
    apiVersion: "postgresql.cnpg.io/v1",
    kind: "Database",
    metadata,
    spec: { cluster, name, owner: name, databaseReclaimPolicy: "retain" },
  }, { ...options, dependsOn: role });

  return new k8s.core.v1.Secret(`${id}-postgres`, {
    metadata: { namespace: namespace.metadata.name },
    stringData: {
      dsn: pulumi.interpolate`postgresql://${name}:${password.result}@postgres-rw.postgres.svc.cluster.local:5432/${name}?sslmode=verify-full`,
      "ca.crt": ca,
    },
  }, { ...options, dependsOn: db });
}
