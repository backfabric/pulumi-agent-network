/**
 * The words a network is described in. A participant is one program, not a machine: each has its
 * own identity and permissions. Names are checked: a typo in `canCall` does not compile.
 */
import type { Program } from "./program";

type Common<Name extends string> = {
  readonly about: string;
  /** Participants it may call, besides those that follow from `model` and `mailbox`. */
  readonly canCall?: readonly Name[];
};

/** Answers questions; has no tools. */
export type Agent<Name extends string = string> = Common<Name> & {
  readonly is: "agent";
  readonly runsOn: "cluster";
  readonly runs: Program<Agent>;
  readonly model: { readonly from: Name; readonly name: string };
  readonly mailbox?: { readonly address: string; readonly acceptsFrom: readonly string[] };
};

/** Gives agents their models. */
export type ModelProvider<Name extends string = string> = Common<Name> & {
  readonly is: "model provider";
  /** "cluster", or the one machine of the cluster to run on: its requests leave from there. */
  readonly runsOn: string;
  /** What callers may ask for. Without it, only OpenAI's chat completions. */
  readonly api?: "openai" | "anthropic";
  readonly runs: Program<ModelProvider>;
};

/** Carries mail between people and agents' mailboxes. */
export type MailService<Name extends string = string> = Common<Name> & {
  readonly is: "mail service";
  readonly runsOn: "cluster";
  readonly runs: Program<MailService>;
};

/** Only calls others. The operator starts it; the network gives it permissions. */
export type Client<Name extends string = string> = Common<Name> & {
  readonly is: "client";
  /** The machine it runs on; for the reader only. */
  readonly runsOn: string;
  /**
   * Its Mesh peer ID, printed when it joins. A public key, not a secret. Programs that share an ID
   * share permissions, so each needs its own.
   */
  readonly peerId: string;
};

export type Participant<Name extends string = string> =
  | Agent<Name>
  | ModelProvider<Name>
  | MailService<Name>
  | Client<Name>;
export type Network = Readonly<Record<string, Participant>>;

export function describe<Name extends string>(participants: Readonly<Record<Name, Participant<NoInfer<Name>>>>) {
  return participants;
}
