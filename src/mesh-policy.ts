import * as k8s from "@pulumi/kubernetes";
import type * as pulumi from "@pulumi/pulumi";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { provider } from "./kubernetes/cluster";
import { restricted, restrictedPod } from "./kubernetes/pods";

/**
 * Applies one part of the Mesh policy whenever that part changes and leaves the other alone: the
 * platform and the participants are separate stacks, but the Mesh has a single policy.
 * `pulumi up` fails if the controller refuses it.
 */
export function applyPolicy(owner: "platform" | "participants", policy: object, dependsOn: pulumi.Resource[] = []) {
  const part = { owner, policy };
  const metadata = { namespace: "agentmesh" };
  const files = new k8s.core.v1.ConfigMap("mesh-policy", {
    metadata,
    data: {
      "policy.json": JSON.stringify(part, null, 2),
      "apply.py": readFileSync(join(__dirname, "../files/apply-policy.py"), "utf8"),
    },
  }, { provider: provider() });

  return new k8s.batch.v1.Job("mesh-policy", {
    metadata,
    spec: {
      backoffLimit: 3,
      activeDeadlineSeconds: 300,
      template: {
        metadata: { labels: { "app.kubernetes.io/name": "agentmesh-policy" } },
        spec: {
          ...restrictedPod,
          restartPolicy: "Never",
          containers: [{
            name: "policy",
            image: "docker.io/library/python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7",
            command: ["python3", "/policy/apply.py"],
            securityContext: restricted,
            volumeMounts: [
              { name: "policy", mountPath: "/policy", readOnly: true },
              { name: "admin", mountPath: "/etc/agentmesh-admin", readOnly: true },
            ],
          }],
          volumes: [
            { name: "policy", configMap: { name: files.metadata.name } },
            { name: "admin", secret: { secretName: "agentmesh-admin", defaultMode: 0o440 } },
          ],
        },
      },
    },
  }, { provider: provider(), dependsOn });
}
