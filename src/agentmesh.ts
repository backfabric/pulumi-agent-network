import * as k8s from "@pulumi/kubernetes";
import * as random from "@pulumi/random";
import type { Entrance } from "./entrance";
import { allow, closedNamespace, holders, mesh, networkPolicy, pods, tcp } from "./kubernetes/access";
import { apiServers, provider } from "./kubernetes/cluster";
import { type Database, databaseEnv, databaseMount, databaseVolume } from "./kubernetes/database";
import { MESH_CONTROLLER, meshToken, meshTokenMount, restricted, restrictedPod } from "./kubernetes/pods";
import { applyPolicy } from "./mesh-policy";
import { platformPolicy } from "./policy";

const VERSION = "v0.4.0";

/**
 * Agent Mesh: the controller, which holds the policy, and the routers programs connect through.
 * Without an entrance, only programs inside the cluster can join.
 */
export function deployAgentMesh(args: { database: Database; entrance?: Entrance }) {
  const namespace = closedNamespace("agentmesh", args.database.access);
  const options = { provider: provider(), parent: namespace };
  const inNamespace = (name: string) => ({ name, namespace: namespace.metadata.name });

  // --- Controller -------------------------------------------------------------------------------

  const adminToken = new random.RandomPassword("agentmesh-admin", { length: 48, special: false }, { parent: namespace });
  const admin = new k8s.core.v1.Secret("agentmesh-admin", {
    metadata: inNamespace("agentmesh-admin"),
    stringData: { token: adminToken.result },
  }, options);

  // The controller checks workload tokens against the cluster's public signing keys.
  const issuer = "agentmesh-issuer-discovery";
  new k8s.rbac.v1.ClusterRole(issuer, {
    metadata: { name: issuer },
    rules: [{ nonResourceURLs: ["/.well-known/openid-configuration", "/openid/v1/jwks"], verbs: ["get"] }],
  }, options);
  new k8s.rbac.v1.ClusterRoleBinding(issuer, {
    metadata: { name: issuer },
    roleRef: { apiGroup: "rbac.authorization.k8s.io", kind: "ClusterRole", name: issuer },
    subjects: [{ apiGroup: "rbac.authorization.k8s.io", kind: "User", name: "system:anonymous" }],
  }, options);

  const db = args.database.connect(namespace);
  const controllerLabels = { "app.kubernetes.io/name": "agentmesh" };
  const controller = new k8s.apps.v1.Deployment("agentmesh", {
    metadata: inNamespace("agentmesh"),
    spec: {
      replicas: 1,
      strategy: { type: "Recreate" },
      selector: { matchLabels: controllerLabels },
      template: {
        metadata: { labels: { ...controllerLabels, ...allow(args.database.access) } },
        spec: {
          ...restrictedPod,
          containers: [{
            name: "agentmesh",
            image: `ghcr.io/google/agentmesh-control-plane:${VERSION}@sha256:a7e9f7ec50b5fc9e0d2fe3905f3148787b41a2cae611a62b65e1539edd4ca442`,
            args: [
              "--bind-address=0.0.0.0:8080",
              `--sts-issuer-url=${MESH_CONTROLLER}`,
              "--db-driver=postgres",
              "--db-dsn-path=/var/run/postgres/dsn",
              "--admin-token-path=/etc/agentmesh-admin/token",
              "--auto-approve-enrollment",
              "--workload-issuer=https://kubernetes.default.svc.cluster.local",
              "--allowed-audiences=agentmesh-audience",
            ],
            env: [
              databaseEnv,
              // Go's default certificate directories plus the cluster's CA.
              { name: "SSL_CERT_DIR", value: "/etc/ssl/certs:/etc/pki/tls/certs:/etc/agentmesh-kube-ca" },
            ],
            ports: [{ name: "http", containerPort: 8080 }],
            startupProbe: { httpGet: { path: "/healthz", port: "http" }, periodSeconds: 5, failureThreshold: 60 },
            readinessProbe: { httpGet: { path: "/readyz", port: "http" } },
            livenessProbe: { httpGet: { path: "/healthz", port: "http" } },
            securityContext: restricted,
            resources: { requests: { cpu: "100m", memory: "128Mi" }, limits: { memory: "512Mi" } },
            volumeMounts: [
              databaseMount,
              { name: "admin", mountPath: "/etc/agentmesh-admin", readOnly: true },
              { name: "kube-ca", mountPath: "/etc/agentmesh-kube-ca", readOnly: true },
            ],
          }],
          volumes: [
            databaseVolume(db),
            { name: "admin", secret: { secretName: admin.metadata.name, defaultMode: 0o440 } },
            { name: "kube-ca", configMap: { name: "kube-root-ca.crt" } },
          ],
        },
      },
    },
  }, options);
  const api = new k8s.core.v1.Service("agentmesh", {
    metadata: inNamespace("agentmesh"),
    spec: { selector: controllerLabels, ports: [{ name: "http", port: 8080, targetPort: "http" }] },
  }, options);

  // --- Routers: one inside the cluster and, with an entrance, one for programs outside it --

  const routerLabels = { "app.kubernetes.io/name": "agentmesh-router" };
  const routers = {
    internal: ["agentmesh-router-internal.agentmesh.svc.cluster.local"],
    ...(args.entrance && {
      external: ["agentmesh-router-external.agentmesh.svc.cluster.local", args.entrance.routerHost],
    }),
  };
  const policy = applyPolicy("platform", platformPolicy(Object.keys(routers)), [controller, api, admin]);
  for (const [location, hosts] of Object.entries(routers)) {
    const name = `agentmesh-router-${location}`;
    const labels = { ...routerLabels, "mesh-location": location };
    const account = new k8s.core.v1.ServiceAccount(name, {
      metadata: inNamespace(name),
      automountServiceAccountToken: false,
    }, options);
    // The router's peer ID; losing the volume gives the router a new one. It binds once the Pod starts.
    const key = new k8s.core.v1.PersistentVolumeClaim(name, {
      metadata: { ...inNamespace(name), annotations: { "pulumi.com/skipAwait": "true" } },
      spec: { storageClassName: "local-path", accessModes: ["ReadWriteOnce"], resources: { requests: { storage: "1Gi" } } },
    }, options);
    new k8s.apps.v1.Deployment(name, {
      metadata: inNamespace(name),
      spec: {
        replicas: 1,
        strategy: { type: "Recreate" },
        selector: { matchLabels: labels },
        template: {
          metadata: { labels },
          spec: {
            ...restrictedPod,
            serviceAccountName: account.metadata.name,
            containers: [{
              name: "agentmesh-router",
              image: `ghcr.io/google/agentmesh-router:${VERSION}@sha256:03916c880caa9881a51bef3ac04a042e507f040bdd396b99db1feae5fc315f22`,
              args: [
                `--control-plane=${MESH_CONTROLLER}`,
                "--insecure-control-plane",
                "--listen=/ip4/0.0.0.0/tcp/4501",
                `--external-addr=${hosts.map(host => `/dns4/${host}/tcp/4501`).join(",")}`,
                `--label=network=${location}`,
                "--jwt-path=/var/run/secrets/agentmesh/token",
                "--keys-path=/data/router.key",
                "--metrics-addr=0.0.0.0:9090",
              ],
              ports: [{ name: "p2p-tcp", containerPort: 4501 }, { name: "metrics", containerPort: 9090 }],
              startupProbe: { httpGet: { path: "/healthz", port: "metrics" }, periodSeconds: 5, failureThreshold: 24 },
              readinessProbe: { httpGet: { path: "/readyz", port: "metrics" }, periodSeconds: 5 },
              livenessProbe: { httpGet: { path: "/healthz", port: "metrics" }, periodSeconds: 15 },
              securityContext: restricted,
              resources: { requests: { cpu: "100m", memory: "128Mi" }, limits: { memory: "512Mi" } },
              volumeMounts: [{ name: "key", mountPath: "/data" }, meshTokenMount],
            }],
            volumes: [{ name: "key", persistentVolumeClaim: { claimName: key.metadata.name } }, meshToken],
          },
        },
      },
    }, { ...options, dependsOn: policy });
    new k8s.core.v1.Service(name, {
      metadata: inNamespace(name),
      spec: { selector: labels, ports: [{ name: "p2p-tcp", port: 4501, targetPort: "p2p-tcp" }] },
    }, options);
  }

  args.entrance?.publish({ namespace, api, routerLabels: { ...routerLabels, "mesh-location": "external" } });

  // --- Traffic ----------------------------------------------------------------------------------

  const outside = args.entrance ? [args.entrance.from] : [];
  // Pods that use the admin token: the policy Job and the manual peer enrollment.
  const operatorPods = {
    matchExpressions: [{ key: "app.kubernetes.io/name", operator: "In", values: ["agentmesh-policy", "agentmesh-peer-enrollment"] }],
  };
  networkPolicy(namespace, "agentmesh-controller", {
    podSelector: { matchLabels: controllerLabels },
    policyTypes: ["Ingress", "Egress"],
    ingress: [{
      from: [holders(mesh), pods(routerLabels), { podSelector: operatorPods }, ...outside],
      ports: tcp(8080),
    }],
    egress: [
      { to: [pods(routerLabels)], ports: tcp(4501) },
      // The Kubernetes API, before and after Service translation; TLS verifies it.
      { to: [{ ipBlock: { cidr: "10.43.0.1/32" } }], ports: tcp(443) },
      { to: apiServers().map(cidr => ({ ipBlock: { cidr } })), ports: tcp(6443) },
    ],
  });
  networkPolicy(namespace, "agentmesh-router", {
    podSelector: { matchLabels: routerLabels },
    policyTypes: ["Ingress", "Egress"],
    ingress: [{
      from: [holders(mesh), pods(routerLabels), pods(controllerLabels), ...outside],
      ports: tcp(4501),
    }],
    egress: [
      { to: [pods(routerLabels)], ports: tcp(4501) },
      { to: [pods(controllerLabels)], ports: tcp(8080) },
    ],
  });
  networkPolicy(namespace, "agentmesh-operator", {
    podSelector: operatorPods,
    policyTypes: ["Egress"],
    egress: [{ to: [pods(controllerLabels)], ports: tcp(8080) }],
  });
}
