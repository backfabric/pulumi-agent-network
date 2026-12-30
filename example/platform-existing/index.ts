import { deployAgentMesh } from "@backfabric/pulumi-agent-network/agentmesh";
import { existingEntrance } from "@backfabric/pulumi-agent-network/existing-entrance";
import { existingPostgres } from "@backfabric/pulumi-agent-network/existing-postgres";

const postgres = existingPostgres({
  adminSecret: { namespace: "postgres", name: "postgres-admin" },
  reachableAt: { namespace: "postgres", podLabels: { app: "postgres" }, port: 5432 },
});

deployAgentMesh({
  database: postgres.database("agentmesh"),
  entrance: existingEntrance({ host: "mesh.example.com", allowFrom: ["192.0.2.0/24"] }),
});
