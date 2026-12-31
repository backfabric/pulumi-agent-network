import { resourceName } from "./connections";
import { closedNamespace, internet, mesh, type ReachableAt, reach } from "./kubernetes/access";
import { meshDeployment } from "./kubernetes/mesh-node";
import type { SecretField } from "./kubernetes/pods";
import type { ModelProvider } from "./language";
import type { Program } from "./program";

/**
 * Gives a network the models behind a URL. The Mesh node passes calls on and adds the key, which
 * callers never see. Which paths they may use follows from `api` in the description.
 */
export const modelApi = ({ url, key, reachableAt }: {
  /** Without `/v1`, which callers add. */
  url: string;
  /**
   * A field of a Secret in the provider's own namespace, sent as `Authorization: Bearer`. For Claude
   * it holds an API key or a token of `claude setup-token`.
   */
  key?: SecretField;
  /** Where the API is, if not at a public address on port 443. */
  reachableAt?: ReachableAt;
}): Program<ModelProvider> => ({ name: participant, participant: { runsOn }, policy }) => {
  if (/\/v1\/*$/.test(url)) throw Error(`${participant}: leave /v1 out of ${url}`);
  const name = resourceName(participant);
  const access = reachableAt ? reach("model-api", reachableAt) : internet;
  meshDeployment(name, closedNamespace(name, mesh, access), {
    access: [access],
    machine: runsOn === "cluster" ? undefined : runsOn,
    node: { services: [{ type: "inference", name, target_url: url, ...(key && { target_auth_path: "/etc/model-api/key" }) }] },
    ...(key && {
      nodeMounts: [{ name: "key", mountPath: "/etc/model-api", readOnly: true }],
      volumes: [{ name: "key", secret: { secretName: key.secret, defaultMode: 0o440, items: [{ key: key.field, path: "key" }] } }],
    }),
  }, { dependsOn: policy });
};
