/**
 * The words a network is described in. A participant is one program, not a machine: each has its
 * own identity and permissions. Names are checked: a typo in `canCall` does not compile.
 */
import type { Program } from "./program";

type Common<Name extends string> = {
  readonly about: string;
  /** Participants it may call, besides its model provider. */
  readonly canCall?: readonly Name[];
};

/**
 * Speaks A2A and nothing else. What it uses are tools that it calls, and what reaches it
 * comes from participants that call it.
 */
export type Agent<Name extends string = string> = Common<Name> & {
  readonly is: "agent";
  readonly runsOn: "cluster";
  readonly runs: Program<Agent>;
  readonly model: { readonly from: Name; readonly name: string };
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

/** An MCP server that others may call. */
export type Tool<Name extends string = string> = Common<Name> & {
  readonly is: "tool";
  /** "cluster", or the one machine of the cluster to run on. */
  readonly runsOn: string;
  readonly runs: Program<Tool>;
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
  | Tool<Name>
  | Client<Name>;
export type Network = Readonly<Record<string, Participant>>;

export function describe<Name extends string>(participants: Readonly<Record<Name, Participant<NoInfer<Name>>>>) {
  return participants;
}
