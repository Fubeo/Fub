#!/bin/bash
# nuovo.sh <ramo> [cartella]: un worktree nuovo in .claude/worktrees/<cartella>
# (di default l'ultima parte del ramo), partito da origin/main appena preso,
# senza upstream (lo mette il primo push di invia.sh) e con node_modules
# collegato a quello del checkout principale. Rifiuta un ramo che esiste già
# e, se il lavoro nuovo è in pausa (pausa.sh), anche il resto, salvo FORZA=1.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
b=$1; [ -n "$b" ] || { echo "uso: nuovo.sh <ramo> [cartella]"; exit 2; }
if p=$(in_pausa) && [ "${FORZA:-}" != 1 ]; then echo "lavoro nuovo in pausa: $p (FORZA=1 se il manutentore l'ha chiesto)"; exit 1; fi
git -C "$FUB_REPO" fetch -q origin main
git -C "$FUB_REPO" rev-parse -q --verify "refs/heads/$b" > /dev/null && { echo "il ramo $b esiste già: $(worktree_di "$b")"; exit 1; }
git -C "$FUB_REPO" ls-remote --exit-code --heads origin "$b" > /dev/null && { echo "il ramo $b esiste già su origin"; exit 1; }
d=$FUB_REPO/.claude/worktrees/${2:-${b##*/}}
[ -e "$d" ] && { echo "la cartella $d esiste già"; exit 1; }
git -C "$FUB_REPO" worktree add -q --no-track -b "$b" "$d" origin/main || exit 1
ln -s "$FUB_REPO/apps/client/node_modules" "$d/apps/client/node_modules"
echo "$d (da main $(git -C "$d" rev-parse --short HEAD); PR mie aperte: $(mie_pr)/$FUB_MAX_PR)"
