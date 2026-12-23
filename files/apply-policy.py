"""Replace one owner's part of the Agent Mesh policy with the mounted one."""
import json
import sys
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import ProxyHandler, Request, build_opener

URL = "http://agentmesh.agentmesh.svc.cluster.local:8080"
TOKEN = Path("/etc/agentmesh-admin/token").read_text().strip()
client = build_opener(ProxyHandler({}))


def call(path: str, body: dict | None = None) -> dict:
    data = None if body is None else json.dumps(body).encode()
    request = Request(URL + path, data, {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"})
    for attempt in range(10):
        try:
            with client.open(request, timeout=10) as response:
                return json.load(response)
        except URLError as error:
            # A new Pod can start before its network rules do. An HTTP answer is final.
            if not isinstance(error.reason, ConnectionRefusedError) or attempt == 9:
                sys.exit(f"{path}: {error}")
            time.sleep(3)


part = json.loads(Path("/policy/policy.json").read_text())


def others(entries: list[dict], role: str) -> list[dict]:
    """The entries that belong to the other owner."""
    platform = lambda name: name == "mesh:role:router" or name.startswith("platform:")
    return [e for e in entries if platform(e[role]) != (part["owner"] == "platform")]


current = call("/admin/policy")
policy = {
    **current,
    "roles": others(current.get("roles", []), "name") + part["policy"]["roles"],
    "bindings": others(current.get("bindings", []), "role") + part["policy"]["bindings"],
}
if call("/policies", policy).get("success") is not True:
    sys.exit("The controller did not confirm the policy.")
print("Policy applied.")
