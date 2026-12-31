#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

const USAGE = "Usage: pulumi-agent-network invite NAME --context CONTEXT";

/** Makes an invitation with which one program outside the cluster can join, once and within a day. */
async function invite(name: string, context: string): Promise<string> {
  const target = ["--context", context, "--namespace", "agentmesh"];
  const admin = execFileSync("kubectl", [...target, "get", "secret", "agentmesh-admin", "--output", "jsonpath={.data.token}"], {
    encoding: "utf8", stdio: ["ignore", "pipe", "inherit"],
  });
  const forward = spawn("kubectl", [...target, "port-forward", "service/agentmesh", ":8080"], { stdio: ["ignore", "pipe", "inherit"] });
  try {
    const port = await new Promise<string>((resolve, reject) => {
      forward.once("error", reject);
      forward.once("exit", () => reject(Error("kubectl port-forward ended early")));
      createInterface(forward.stdout).on("line", line => {
        const found = line.match(/^Forwarding from 127\.0\.0\.1:(\d+)/)?.[1];
        if (found) resolve(found);
      });
    });
    const response = await fetch(`http://127.0.0.1:${port}/admin/bootstrap-tokens`, {
      method: "POST",
      headers: { authorization: `Bearer ${Buffer.from(admin, "base64")}`, "content-type": "application/json" },
      body: JSON.stringify({ role: "mesh:role:node", ttl_hours: 24, max_usages: 1, description: name }),
    });
    if (!response.ok) throw Error(`The controller refused: ${response.status} ${await response.text()}`);
    return (await response.json() as { token: string }).token;
  } finally {
    forward.kill();
  }
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { context: { type: "string" } } });
  const [command, name, ...rest] = positionals;
  if (command !== "invite" || !name || rest.length || !values.context) throw Error(USAGE);
  console.log(await invite(name, values.context));
  console.error(`An invitation for ${name}. It works once, within 24 hours, and gives no permissions.`);
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
