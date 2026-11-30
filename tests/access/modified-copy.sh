#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
asset_dir=$(mktemp -d)
trap 'rm -r "$asset_dir"' EXIT
output="$1"
artifact() {
  curl --fail --silent --show-error "https://repo.maven.apache.org/maven2/$1" -o "$asset_dir/${1##*/}"
}
artifact com/healthmarketscience/jackcess/jackcess/4.0.11/jackcess-4.0.11.jar
artifact org/apache/commons/commons-lang3/3.18.0/commons-lang3-3.18.0.jar
artifact commons-logging/commons-logging/1.3.5/commons-logging-1.3.5.jar
cp "07-rt-careflow/1. puvodni verze aplikace/Plánování radioterapie hackathon.accdb" "$asset_dir/modified.accdb"
java --class-path "$asset_dir/*" tests/access/ModifyAccess.java "$asset_dir/modified.accdb"
cp "$asset_dir/modified.accdb" "$output"
