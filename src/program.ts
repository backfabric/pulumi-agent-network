import type { Resource } from "@pulumi/pulumi";
import type { Network, Participant } from "./language";

/**
 * Deploys one participant. It may return values the operator needs, such as a first password.
 * The description only names the program; where and how it runs is the program's own business.
 */
export type Program<P extends Participant = Participant> = (on: {
  /** The participant's name in the description. */
  name: string;
  participant: P;
  network: Network;
  /** The Mesh policy that lets it join. */
  policy: Resource;
}) => object | void;
