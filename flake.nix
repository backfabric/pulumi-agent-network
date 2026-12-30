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
      in {
        default = pkgs.mkShell {
          packages = [ pulumiCli pkgs.nodejs_22 pkgs.postgresql ]; # PostgreSQL for the tests.
          PULUMI_IGNORE_AMBIENT_PLUGINS = "true";
          PULUMI_SKIP_UPDATE_CHECK = "true";
        };
      }
    );
  };
}
