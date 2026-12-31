/**
 * The words a network is described in. A participant is one program, not a machine: each has its
 * own identity and permissions. Names are checked: a typo in `canCall` does not compile.
 *
 * `runs` names the program that the network runs in the cluster. A participant that somebody runs
 * elsewhere has a `peerId` instead. Others call both in the same way.
 */
import type { Program } from "./program";

type Common<Name extends string> = {
  readonly about: string;
  /** Participants it may call, besides its model provider. */
  readonly canCall?: readonly Name[];
};

type Model<Name extends string> = { readonly from: Name; readonly name: string };

/**
 * Speaks A2A and nothing else. What it uses are tools that it calls, and what reaches it
 * comes from participants that call it.
 */
export type Agent<Name extends string = string> = Common<Name> & {
  readonly is: "agent";
  readonly runsOn: "cluster";
  readonly runs: Program<Agent>;
  readonly peerId?: never;
  readonly model: Model<Name>;
};

/** Gives agents their models. */
export type ModelProvider<Name extends string = string> = Common<Name> & {
  readonly is: "model provider";
  /** "cluster", or the one machine of the cluster to run on: its requests leave from there. */
  readonly runsOn: string;
  /** What callers may ask for. Without it, only OpenAI's chat completions. */
  readonly api?: "openai" | "anthropic";
  readonly runs: Program<ModelProvider>;
  readonly peerId?: never;
};

/** An MCP server that others may call. */
export type Tool<Name extends string = string> = Common<Name> & {
  readonly is: "tool";
  /** "cluster", or the one machine of the cluster to run on. */
  readonly runsOn: string;
  readonly runs: Program<Tool>;
  readonly peerId?: never;
};

/** Runs outside the cluster. Its owner starts it; the network gives it permissions. */
type Outside<Name extends string> = Common<Name> & {
  readonly runs?: never;
  /** The machine it runs on; for the reader only. */
  readonly runsOn: string;
  /**
   * Its Mesh peer ID, printed when it joins. A public key, not a secret. Programs that share an ID
   * share permissions, so each needs its own. Only model providers without `canCall` may share one:
   * a machine can serve several through one node.
   */
  readonly peerId: string;
};

/** Only calls others. */
export type Client<Name extends string = string> = Outside<Name> & { readonly is: "client" };

/** An agent, a model provider or a tool outside the cluster. */
export type External<Name extends string = string> = Outside<Name> & (
  /** Without `model`, it brings its own. */
  | { readonly is: "agent"; readonly model?: Model<Name> }
  | { readonly is: "model provider"; readonly api?: ModelProvider["api"] }
  | { readonly is: "tool" }
);

export type Participant<Name extends string = string> =
  | Agent<Name>
  | ModelProvider<Name>
  | Tool<Name>
  | Client<Name>
  | External<Name>;
export type Network = Readonly<Record<string, Participant>>;

export function describe<Name extends string>(participants: Readonly<Record<Name, Participant<NoInfer<Name>>>>) {
  return participants;
}
