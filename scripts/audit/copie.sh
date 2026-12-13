#!/bin/sh
# Une copie jetable de l'app avec une démo neuve (http://localhost:8085). Usage : sh scripts/audit/copie.sh [stop]
cd "$(dirname "$0")/../.." || exit 1
export PROJET=niikao-audit DB_PORT=5444 APP_PORT=8085 SEED_DEMO=true SITE_DOMAIN=localhost
docker compose -p niikao-audit down -v >/dev/null 2>&1
[ "$1" = stop ] && exit 0
docker compose -p niikao-audit up -d --build >/dev/null 2>&1 || { echo "ÉCHEC : la copie de test ne démarre pas"; exit 1; }
n=0; until curl -sf http://localhost:8085/api/health >/dev/null; do n=$((n+1)); [ $n -gt 60 ] && { echo "ÉCHEC : la copie de test ne répond pas"; exit 1; }; sleep 2; done
sleep 3
