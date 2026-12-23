import { deployParticipants } from "@backfabric/pulumi-agent-network/participants";
import { network } from "../network";

export const outputs = deployParticipants(network);
