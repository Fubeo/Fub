#!/bin/bash
# statici.sh [worktree]: i controlli leggeri della CI, in parallelo (pochi
# secondi). Ogni `node .github/scripts/check-*.mjs` che ci.yml lancia senza
# argomenti (l'elenco si legge da ci.yml: un controllo nuovo entra da solo),
# più rustfmt sui .rs cambiati rispetto a main (fuori da vendor/) e la verifica dei derivati del
# tema se il tema è cambiato. Stampa solo i rossi; esce 1 se ce n'è uno.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
w=$(git -C "${1:-.}" rev-parse --show-toplevel) || exit 2
out=$(mktemp -d "$FUB_LOG/statici.XXXXXX")
# Vogliono argomenti, gli specchi dei motori, un browser o cargo (il modulo
# WebAssembly del ponte dei documenti): restano alla CI.
salta='check-motori|check-release-gate|check-mermaid|check-docx-wasm'
grep -oE 'node \.github/scripts/check-[a-z0-9-]+\.mjs *($|&&|;|\|)' "$w/.github/workflows/ci.yml" |
  grep -oE 'check-[a-z0-9-]+' | sort -u | grep -vE "^($salta)$" > "$out/elenco"
(cd "$w" && xargs -P 8 -I{} sh -c 'node .github/scripts/{}.mjs > "$0/{}.log" 2>&1 || echo {} >> "$0/rossi"' "$out" < "$out/elenco")
base=$(git -C "$w" merge-base HEAD origin/main)
# Le copie in vendor/ restano come l'upstream più le patch: sono fuori dal
# workspace e `cargo fmt --all` della CI non le guarda.
rs=$(cd "$w" && { git diff --name-only --diff-filter=AMR "$base" -- '*.rs'; git ls-files --others --exclude-standard -- '*.rs'; } | grep -v '^vendor/' | sort -u)
if [ -n "$rs" ]; then
  ed=$(grep -m1 -E '^edition *=' "$w/Cargo.toml" | grep -oE '20[0-9]{2}')
  # shellcheck disable=SC2086
  (cd "$w" && rustfmt --check --edition "${ed:-2021}" $rs) > "$out/rustfmt.log" 2>&1 || echo rustfmt >> "$out/rossi"
fi
if git -C "$w" diff --name-only "$base" -- apps/client/src/theme apps/client/theme | grep -q .; then
  [ -e "$w/apps/client/node_modules" ] || ln -s "$FUB_REPO/apps/client/node_modules" "$w/apps/client/node_modules"
  (cd "$w/apps/client" && npm run -s theme:verify) > "$out/theme-verify.log" 2>&1 || echo theme-verify >> "$out/rossi"
fi
if [ -s "$out/rossi" ]; then
  sort "$out/rossi" | while read -r s; do echo "✗ $s"; tail -n 8 "$out/$s.log" | sed 's/^/    /'; done
  exit 1
fi
echo "statici: $(wc -l < "$out/elenco") controlli verdi${rs:+, rustfmt}"; rm -rf "$out"
