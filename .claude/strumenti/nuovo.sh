#!/bin/bash
# nuovo.sh <ramo> [cartella]: un worktree nuovo in .claude/worktrees/<cartella>
# (di default l'ultima parte del ramo), partito da origin/main appena preso,
# senza upstream (lo mette il primo push di invia.sh) e con node_modules
# collegato a quello del checkout principale. Rifiuta un ramo che esiste già
# e, se il lavoro nuovo è in pausa (pausa.sh), anche il resto, salvo FORZA=1.
# Rifiuta anche quando i rami in volo (le mie PR aperte non in bozza e quelli
# in coda) sono già FUB_MAX_AREE (3): poche aree alla volta finiscono prima
# di molte a metà, che si contendono CI e cluster e si allineano a vicenda;
# FORZA=1 per una correzione che sblocca le altre.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
b=$1; [ -n "$b" ] || { echo "uso: nuovo.sh <ramo> [cartella]"; exit 2; }
if p=$(in_pausa) && [ "${FORZA:-}" != 1 ]; then echo "lavoro nuovo in pausa: $p (FORZA=1 se il manutentore l'ha chiesto)"; exit 1; fi
if [ "${FORZA:-}" != 1 ]; then
  volo=$(( $(cd "$FUB_REPO" && gh pr list --author @me --json isDraft -q '[.[] | select(.isDraft | not)] | length') + $(ls "$FUB_STATO/coda/"*.conf 2>/dev/null | wc -l) ))
  [ "$volo" -ge "${FUB_MAX_AREE:-3}" ] && { echo "già $volo rami in volo (PR aperte e coda), il tetto è ${FUB_MAX_AREE:-3}: chiudine uno prima (FORZA=1 per una correzione che sblocca le altre)"; exit 1; }
fi
git -C "$FUB_REPO" fetch -q origin main
git -C "$FUB_REPO" rev-parse -q --verify "refs/heads/$b" > /dev/null && { echo "il ramo $b esiste già: $(worktree_di "$b")"; exit 1; }
git -C "$FUB_REPO" ls-remote --exit-code --heads origin "$b" > /dev/null && { echo "il ramo $b esiste già su origin"; exit 1; }
d=$FUB_REPO/.claude/worktrees/${2:-${b##*/}}
[ -e "$d" ] && { echo "la cartella $d esiste già"; exit 1; }
git -C "$FUB_REPO" worktree add -q --no-track -b "$b" "$d" origin/main || exit 1
ln -s "$FUB_REPO/apps/client/node_modules" "$d/apps/client/node_modules"
echo "$d (da main $(git -C "$d" rev-parse --short HEAD); PR mie aperte: $(mie_pr)/$FUB_MAX_PR)"
