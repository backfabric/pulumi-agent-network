import { deployAgentMesh } from "@backfabric/pulumi-agent-network/agentmesh";
import { database, deployPostgres } from "@backfabric/pulumi-agent-network/postgres";
import { deployTailscale } from "@backfabric/pulumi-agent-network/tailscale";

const { cluster, ca } = deployPostgres();
deployAgentMesh({
  database: database("agentmesh", { ca, dependsOn: [cluster] }),
  entrance: deployTailscale({ tailnet: "example.ts.net" }),
});

/** Programs that keep data in this PostgreSQL need it to check the server. */
export const postgresCa = ca;
