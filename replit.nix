{pkgs}: {
  deps = [
    pkgs.jq
    pkgs.nodePackages.prettier
    pkgs.postgresql
  ];
}
