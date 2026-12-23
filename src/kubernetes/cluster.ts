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

/** Charts are rendered for this version, so a preview gives the same result with and without a cluster. */
export const kubeVersion = () => config().require("version");

/** Where the Kubernetes API servers listen on port 6443, as CIDRs. */
export const apiServers = () => config().requireObject<string[]>("apiServers");
