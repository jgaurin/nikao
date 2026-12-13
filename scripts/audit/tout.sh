#!/bin/sh
# Un tour complet d'audit (docs/criteres-perfection.md). Usage : sh scripts/audit/tout.sh <dossier>
cd "$(dirname "$0")/../.." || exit 1
export DB_PORT="${DB_PORT:-5442}" APP_PORT="${APP_PORT:-8083}"
out="$1"
echo "— types et tests"; npm run typecheck 2>&1 | grep -c "error TS" ; npm test 2>&1 | grep -E "^ℹ (pass|fail)"
echo "— écrans"; node scripts/audit/ecrans.mjs "$out/ecrans" | grep -v "^✓"
echo "— écrans client, marque orange"; MARQUE="#e63c00,moderne,blanc" node scripts/audit/ecrans.mjs "$out/orange" client | grep -v "^✓"
echo "— écrans client, marque bleu nuit"; MARQUE="#1f2937,elegant,gris" node scripts/audit/ecrans.mjs "$out/nuit" client | grep -v "^✓"
echo "— parcours"; node scripts/audit/parcours.mjs "$out/parcours" | grep -v "^✓"
echo "— premier jour"; node scripts/audit/premier-jour.mjs "$out/jour" | grep -v "^✓"
echo "— hors réseau"; node scripts/audit/hors-ligne.mjs "$out/hors-ligne" | grep -v "^✓"
echo "— noms longs"; node scripts/audit/noms-longs.mjs "$out/noms" | grep -v "^✓"
