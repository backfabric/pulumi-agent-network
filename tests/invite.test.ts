import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import type { Network } from "../src/language";
import { body, close, listen, startMesh } from "./mesh";

const network: Network = { files: { is: "tool", runsOn: "cluster", runs: () => {}, about: "Keeps files." } };

test("an invitation lets one program join, once and without permissions", async () => {
  const files = createServer((_, res) => res.end("reached"));
  const bin = mkdtempSync(join(tmpdir(), "kubectl-"));
  const mesh = await startMesh(network, { files: [{ type: "mcp", name: "files", target_url: `${await listen(files)}/mcp` }] });
  try {
    // Stands in for the cluster: knows the admin token and where the controller is.
    writeFileSync(join(bin, "kubectl"), `#!/bin/sh
case "$*" in
  "--context example --namespace agentmesh get secret agentmesh-admin "*) printf %s "${Buffer.from(mesh.admin).toString("base64")}" ;;
  "--context example --namespace agentmesh port-forward service/agentmesh :8080") echo "Forwarding from 127.0.0.1:${new URL(mesh.hub).port} -> 8080"; exec sleep 60 ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
`, { mode: 0o755 });
    const { stdout } = await promisify(execFile)(process.execPath, ["--import", "tsx", "src/cli.ts", "invite", "alice_laptop", "--context", "example"], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    const invitation = stdout.trim();

    assert.match(await mesh.join("laptop", invitation), /^12D3/);
    const answer = await mesh.call("laptop", "files", "", { body: "{}" });
    assert.equal(answer.statusCode, 403, String(await body(answer)));
    await assert.rejects(mesh.join("stranger", invitation), /max usages exceeded/);
  } finally {
    await mesh.stop();
    close(files);
    rmSync(bin, { recursive: true });
  }
});
