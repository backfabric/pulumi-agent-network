{
  description = "Pulumi modules for networks of AI agents";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-26.05-darwin";
  outputs = { nixpkgs, ... }: {
    devShells = nixpkgs.lib.genAttrs [ "aarch64-darwin" "aarch64-linux" "x86_64-linux" ] (
      system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
        # Install the Kubernetes plugin from the locked npm package, not the bundled providers.
        pulumiCli = pkgs.pulumi-bin.overrideAttrs (old: {
          srcs = [ (builtins.head old.srcs) ];
          postUnpack = "";
        });
        # The tests send calls through a real Mesh, of the version that src/ deploys.
        agentmesh = pkgs.runCommand "agentmesh" { } ''
          mkdir -p $out/bin
          tar -xzf ${pkgs.fetchurl {
            url = "https://github.com/google/agentmesh/releases/download/v0.4.0/agentmesh_${{
              aarch64-darwin = "Darwin_arm64";
              aarch64-linux = "Linux_arm64";
              x86_64-linux = "Linux_x86_64";
            }.${system}}.tar.gz";
            hash = {
              aarch64-darwin = "sha256-4PWZzgo5y6gQtxcYrnIvmBjCdnaxk1duKPM78ZYmVs8=";
              aarch64-linux = "sha256-Z+otUhbLpCzv+sZhTlWNmMONQeXL2PA08/pLSv7MW9I=";
              x86_64-linux = "sha256-HGsnunUJ4jfszs+46Bru9wgd/AGqlbwUysVURLRYCzs=";
            }.${system};
          }} -C $out/bin agentmesh-node agentmesh-one
        '';
      in {
        default = pkgs.mkShell {
          packages = [ pulumiCli pkgs.nodejs_22 pkgs.postgresql agentmesh ]; # The last two are for the tests.
          PULUMI_IGNORE_AMBIENT_PLUGINS = "true";
          PULUMI_SKIP_UPDATE_CHECK = "true";
        };
      }
    );
  };
}
