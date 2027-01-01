#!/bin/bash
# statici.sh [worktree]: i controlli leggeri della CI, in parallelo (pochi
# secondi). Ogni `node .github/scripts/check-*.mjs` che ci.yml lancia senza
# argomenti (l'elenco si legge da ci.yml: un controllo nuovo entra da solo),
# più rustfmt sui .rs cambiati rispetto a main e la verifica dei derivati del
# tema se il tema è cambiato. Con un cambio in crates/ anche i test di struttura
# di fub-abi (dipendenze, regole dichiarate): leggono i sorgenti di tutti i crate,
# e compilano solo fub-abi. Stampa solo i rossi; esce 1 se ce n'è uno.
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
# `cargo fmt --all` della CI guarda anche le copie dei motori in vendor/ da cui
# il workspace dipende, ma ci mette venti secondi: solo se una è cambiata.
pacchetti=()
rs=$(cd "$w" && { git diff --name-only --diff-filter=AMR "$base" -- '*.rs'; git ls-files --others --exclude-standard -- '*.rs'; } | sort -u)
formattati=$rs
if grep -q '^vendor/' <<< "$rs"; then
  (cd "$w" && cargo fmt --all --check) > "$out/rustfmt.log" 2>&1 || echo rustfmt >> "$out/rossi"
elif [ -n "$rs" ]; then
  # I crate del workspace con `cargo fmt`, come la CI: `rustfmt` sul file solo
  # non sempre è d'accordo. Gli altri .rs (esempi, banchi) col file.
  membri=$(sed -nE 's#^crates/([^/]+)/.*#\1#p' <<< "$rs" | sort -u)
  for m in $membri; do
    nome=$(sed -nE 's/^name *= *"([^"]+)".*/\1/p' "$w/crates/$m/Cargo.toml" 2> /dev/null | head -n1)
    [ -n "$nome" ] && pacchetti+=(-p "$nome")
  done
  if [ -n "${pacchetti:-}" ]; then
    (cd "$w" && cargo fmt "${pacchetti[@]}" --check) > "$out/rustfmt.log" 2>&1 || echo rustfmt >> "$out/rossi"
  fi
  rs=$(grep -v '^crates/' <<< "$rs")
fi
if [ -n "$rs" ] && ! grep -q '^vendor/' <<< "$rs"; then
  ed=$(grep -m1 -E '^edition *=' "$w/Cargo.toml" | grep -oE '20[0-9]{2}')
  # shellcheck disable=SC2086
  (cd "$w" && rustfmt --check --edition "${ed:-2021}" $rs) >> "$out/rustfmt.log" 2>&1 || echo rustfmt >> "$out/rossi"
fi
if git -C "$w" diff --name-only "$base" -- apps/client/src/theme apps/client/theme | grep -q .; then
  [ -e "$w/apps/client/node_modules" ] || ln -s "$FUB_REPO/apps/client/node_modules" "$w/apps/client/node_modules"
  (cd "$w/apps/client" && npm run -s theme:verify) > "$out/theme-verify.log" 2>&1 || echo theme-verify >> "$out/rossi"
fi
abi=
if [ -d "$w/crates/fub-abi" ] && command -v cargo > /dev/null &&
  (cd "$w" && { git diff --name-only "$base" -- crates Cargo.toml Cargo.lock; git ls-files --others --exclude-standard -- crates; }) | grep -q .; then
  abi=1
  cargo test -q --manifest-path "$w/Cargo.toml" -p fub-abi --test tutti > "$out/fub-abi.log" 2>&1 || echo fub-abi >> "$out/rossi"
fi
if [ -s "$out/rossi" ]; then
  sort "$out/rossi" | while read -r s; do echo "✗ $s"; tail -n 8 "$out/$s.log" | sed 's/^/    /'; done
  exit 1
fi
echo "statici: $(wc -l < "$out/elenco") controlli verdi${formattati:+, rustfmt}${abi:+, struttura dei crate}"; rm -rf "$out"
