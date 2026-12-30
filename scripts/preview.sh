#!/usr/bin/env bash
# Preview the example network without a cluster or real secrets. Run `npm run build` first.
# Usage: preview.sh [DIR]   keep the generated manifests in DIR
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
out=${1:+$(mkdir -p "$1" && cd "$1" && pwd)}
out=${out:-$work/rendered}

mkdir "$work/state" "$work/repo"
cp -R "$root/example/." "$work/repo/"
mkdir -p "$work/repo/node_modules/@backfabric"
ln -s "$root"/node_modules/* "$work/repo/node_modules/"
ln -s "$root" "$work/repo/node_modules/@backfabric/pulumi-agent-network"
export PULUMI_BACKEND_URL="file://$work/state" PULUMI_CONFIG_PASSPHRASE=preview PULUMI_SKIP_UPDATE_CHECK=true
export KUBECONFIG="$work/no-cluster"

stack() { # project
  cd "$work/repo/$1"
  pulumi stack init preview --non-interactive >/dev/null
  pulumi config set cluster:renderTo "$out/$1"
  pulumi config set cluster:version v1.35.10
  pulumi config set --path 'cluster:apiServers[0]' 192.0.2.0/24
}
render() { # project; writes files, there is no cluster to reach
  [[ $out == "$work"/* ]] || pulumi up --yes --skip-preview --non-interactive >"$work/$1.log" 2>&1 || { cat "$work/$1.log" >&2; exit 1; }
}

echo "=== platform"
stack platform
pulumi config set --secret tailscaleOauth '{"client_id":"preview","client_secret":"preview"}'
pulumi preview --non-interactive
render platform

echo "=== platform-existing"
stack platform-existing
pulumi preview --non-interactive
render platform-existing

echo "=== participants"
stack participants
pulumi preview --non-interactive
render participants
