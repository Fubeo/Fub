#!/bin/bash
# installa.sh [ref]: copia gli strumenti in ${FUB_STRUMENTI_DIR:-~/.cache/fub-strumenti}
# (la cartella che CLAUDE_DEVICE.md nomina). Senza ref prende questa cartella;
# con un ref (es. origin/main) li prende da quel commit, senza checkout.
# Scrive ~/.config/fub-strumenti.conf solo se manca, con i valori da
# riempire. Il Stop hook non lo tocca: dice solo se la copia nel repo è
# diversa da quella installata.
set -e
src=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
dest=${FUB_STRUMENTI_DIR:-$HOME/.cache/fub-strumenti}
conf=${FUB_STRUMENTI_CONF:-$HOME/.config/fub-strumenti.conf}
mkdir -p "$dest"
if [ -n "${1:-}" ]; then
  top=$(git -C "$src" rev-parse --show-toplevel); tmp=$(mktemp -d)
  git -C "$top" archive "$1" .claude/strumenti | tar -x -C "$tmp"; src=$tmp/.claude/strumenti
fi
for f in "$src"/*.sh "$src"/*.cjs "$src"/*.txt; do
  case $(basename "$f") in installa.sh | hook-*) continue ;; esac
  cp "$f" "$dest/"
done
chmod +x "$dest"/*.sh
echo "installati $(ls "$src"/*.sh "$src"/*.cjs "$src"/*.txt | grep -vc 'installa.sh\|hook-') file in $dest"
if [ ! -f "$conf" ]; then
  repo=$(dirname "$(git -C "$src" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo /percorso/di/Fub/.git)")
  mkdir -p "$(dirname "$conf")"
  cat > "$conf" <<CONF
# Strumenti dell'agente di Fub: i valori di questa macchina (README in .claude/strumenti).
FUB_REPO=$repo
# FUB_LOG=/tmp/fub-strumenti
# FUB_PATH=\$HOME/.cargo/bin:\$HOME/.local/opt/node/bin
# FUB_MAX_PR=8
# FUB_ISSUE_AREE=<numero dell'issue con le aree>
# FUB_CLUSTER=<nome ssh del cluster>
# FUB_CLUSTER_CLONE=<clone sul cluster, es. ~/fub-cluster/Fub-release>
# FUB_CLUSTER_ENV='export CARGO_TARGET_DIR=...'
# FUB_DEB_DIR='~/Fub-build'
# FUB_DEB_NOME=<nome fisso del .deb, vuoto = quello della build>
CONF
  echo "scritto $conf: controlla i valori"
fi
h=$HOME/.claude/hooks/fub-mai-aspettare-ci.sh
if [ ! -f "$h" ]; then echo "hook: non installato (copia a mano hook-mai-aspettare-ci.sh, vedi README)"
elif cmp -s "$src/hook-mai-aspettare-ci.sh" "$h"; then echo "hook: uguale alla copia nel repo"
else echo "hook: DIVERSO dalla copia nel repo (non lo tocco: diff $src/hook-mai-aspettare-ci.sh $h)"; fi
[ -n "${tmp:-}" ] && rm -rf "$tmp"
exit 0
