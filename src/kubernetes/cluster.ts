import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";

const config = () => new pulumi.Config("cluster");
let connected: k8s.Provider | undefined;

/** The stack's cluster. Its context is always explicit; kubectl's current context is never used. */
export function provider() {
  const renderTo = config().get("renderTo");
  return connected ??= new k8s.Provider(
    "cluster",
    renderTo ? { renderYamlToDirectory: renderTo } : { context: config().require("context") },
  );
}

/**
 * The values of a Secret that is already in the cluster. They are kept encrypted in the Pulumi state.
 * When manifests are only rendered there is no cluster to ask, and `example` stands in for them.
 */
export function existingSecret({ namespace, name }: { namespace: string; name: string }, example: Record<string, string>) {
  if (config().get("renderTo")) return pulumi.output(example);
  return k8s.core.v1.Secret.get(`${namespace}/${name}`, `${namespace}/${name}`, {
    provider: provider(),
    additionalSecretOutputs: ["metadata"], // `kubectl apply` leaves a copy of the values in an annotation.
  }).data.apply(data => Object.fromEntries(
    Object.entries(data ?? {}).map(([key, value]) => [key, Buffer.from(value, "base64").toString()]),
  ));
}

/** Charts are rendered for this version, so a preview gives the same result with and without a cluster. */
export const kubeVersion = () => config().require("version");

/** Where the Kubernetes API servers listen on port 6443, as CIDRs. */
export const apiServers = () => config().requireObject<string[]>("apiServers");
