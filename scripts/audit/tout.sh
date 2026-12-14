#!/bin/sh
# Un tour complet d'audit (docs/criteres-perfection.md). Usage : sh scripts/audit/tout.sh <dossier>
cd "$(dirname "$0")/../.." || exit 1
# Les parcours laissent des séances, des bilans et des comptes : tout se passe sur une copie jetable avec une démo neuve,
# effacée à la fin. La démo que l'on ouvre soi-même (8083) n'est jamais touchée.
export PROJET=niikao-audit DB_PORT=5444 APP_PORT=8085 BASE=http://localhost:8085 SEED_DEMO=true SITE_DOMAIN=localhost
out="$1"
trap 'sh scripts/audit/copie.sh stop' EXIT
trap 'exit 1' INT TERM
sh scripts/audit/copie.sh || exit 1
echo "— types et tests"; npm run typecheck 2>&1 | grep -c "error TS" ; npm test 2>&1 | grep -E "^ℹ (pass|fail)"
echo "— écrans"; node scripts/audit/ecrans.mjs "$out/ecrans" | grep -v "^✓"
echo "— écrans client, marque orange"; MARQUE="#e63c00,moderne,blanc" node scripts/audit/ecrans.mjs "$out/orange" client | grep -v "^✓"
echo "— écrans client, marque bleu nuit"; MARQUE="#1f2937,elegant,gris" node scripts/audit/ecrans.mjs "$out/nuit" client | grep -v "^✓"
echo "— parcours"; node scripts/audit/parcours.mjs "$out/parcours" | grep -v "^✓"
echo "— page publique du coach"; node scripts/audit/vitrine.mjs "$out/vitrine" | grep -v "^✓"
echo "— premier jour"; node scripts/audit/premier-jour.mjs "$out/jour" | grep -v "^✓"
echo "— hors réseau"; node scripts/audit/hors-ligne.mjs "$out/hors-ligne" | grep -v "^✓"
echo "— vitesse à froid"; node scripts/audit/vitesse.mjs "$out/vitesse" | grep -v "^✓"
echo "— clavier"; node scripts/audit/clavier.mjs "$out/clavier" | grep -v "^✓"
echo "— noms longs"; node scripts/audit/noms-longs.mjs "$out/noms" | grep -v "^✓"
