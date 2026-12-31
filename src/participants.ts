import type { Network } from "./language";
import { applyPolicy } from "./mesh-policy";
import { meshPolicy } from "./policy";
import type { Program } from "./program";

/**
 * Everyone on the network that this network runs, with the Mesh policy that follows from the
 * description. Those outside the cluster only get permissions. Returns what the programs return.
 */
export function deployParticipants(network: Network) {
  const policy = applyPolicy("participants", meshPolicy(network));
  const outputs: Record<string, object> = {};
  for (const [name, participant] of Object.entries(network)) {
    if (participant.peerId !== undefined) continue;
    const output = (participant.runs as Program)({ name, participant, network, policy });
    if (output) outputs[name] = output;
  }
  return outputs;
}
