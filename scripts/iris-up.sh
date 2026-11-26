#!/usr/bin/env bash
# Starts IRIS for Health (Docker), creates the FHIR R4 server and loads the Synthea demo patients.
# Idempotent: safe to run again. First run downloads ~1.6 GB and takes a few minutes.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a

IRIS_URL="${IRIS_URL:-http://localhost:52773}"
AUTH="${IRIS_USER:-SuperUser}:${IRIS_PASSWORD:-SYS}"
FHIR="$IRIS_URL${IRIS_FHIR_PATH:-/fhir/r4}"
NS="${IRIS_NAMESPACE:-FHIRSERVER}"
COMPOSE="docker compose -f infra/iris/docker-compose.yml"

echo "▶ Starting IRIS container"
$COMPOSE up -d --build

echo -n "▶ Waiting for IRIS"
for _ in $(seq 1 150); do
  if docker exec hjb-iris iris session IRIS -U %SYS 'write 1' >/dev/null 2>&1; then break; fi
  echo -n "."; sleep 2
done
echo

if curl -fsS -u "$AUTH" "$FHIR/metadata" -o /dev/null 2>/dev/null; then
  echo "✓ FHIR server already exists at $FHIR"
else
  echo "▶ Creating namespace $NS and FHIR server (takes 1-3 minutes)"
  docker exec -i hjb-iris iris session IRIS -U HSLIB <<OBJ >/dev/null
do ##class(HS.Util.Installer.Foundation).Install("$NS")
zn "$NS"
do ##class(HS.FHIRServer.Installer).InstallNamespace()
do ##class(HS.FHIRServer.Installer).InstallInstance("${IRIS_FHIR_PATH:-/fhir/r4}","HS.FHIRServer.Storage.JsonAdvSQL.InteractionsStrategy","hl7.fhir.r4.core@4.0.1")
halt
OBJ
  curl -fsS -u "$AUTH" "$FHIR/metadata" -o /dev/null || { echo "✗ FHIR server not reachable after install"; exit 1; }
  echo "✓ FHIR server created"
fi

count=$(curl -fsS -u "$AUTH" -H 'Accept: application/fhir+json' "$FHIR/Patient?_summary=count" | sed -E 's/.*"total":([0-9]+).*/\1/')
if [ "${count:-0}" -gt 0 ]; then
  echo "✓ $count patients already loaded"
else
  echo "▶ Loading Synthea demo data"
  loaded=""
  # Hospital and practitioner bundles first: patient bundles reference them.
  for f in infra/iris/data/fhir/hospitalInformation*.json infra/iris/data/fhir/practitionerInformation*.json infra/iris/data/fhir/*.json; do
    [ -f "$f" ] || continue
    case "$loaded " in *" $f "*) continue ;; esac
    loaded="$loaded $f"
    printf '  %s ' "$(basename "$f")"
    curl -fsS -u "$AUTH" -X POST -H 'Content-Type: application/fhir+json' -H 'Accept: application/fhir+json' \
      --data-binary "@$f" "$FHIR" -o /dev/null -w '%{http_code}\n'
  done
fi

echo
echo "IRIS is ready."
echo "  FHIR:       $FHIR   ($AUTH)"
echo "  Portal:     $IRIS_URL/csp/sys/UtilHome.csp"
echo "  SQL:        $IRIS_URL/csp/sys/exp/%25CSP.UI.Portal.SQL.Home.zen?\$NAMESPACE=$NS"
