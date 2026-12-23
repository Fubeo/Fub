#!/bin/bash
# nuovo.sh <ramo> [cartella]: un worktree nuovo in .claude/worktrees/<cartella>
# (di default l'ultima parte del ramo), partito da origin/main appena preso,
# senza upstream (lo mette il primo push di invia.sh) e con node_modules
# collegato a quello del checkout principale. Rifiuta un ramo che esiste già
# e, se il lavoro nuovo è in pausa (pausa.sh), anche il resto, salvo FORZA=1.
# Rifiuta anche quando i rami in volo sono già FUB_MAX_AREE (3): le mie PR
# aperte non in bozza e i rami in coda, tolti quelli già approvati
# (approva.sh), che aspettano solo la CI e il custode. Poche aree alla volta
# finiscono prima di molte a metà, che si contendono CI e cluster e si
# allineano a vicenda; FORZA=1 per una correzione che sblocca le altre.
#
# nuovo.sh --apri <ramo> [cartella] (fub apri): la cartella di un ramo che c'è
# già, qui o solo su origin (una PR da correggere dopo che la sua cartella è
# stata tolta): se ha già un worktree ne stampa il percorso; altrimenti lo
# crea sul ramo, con l'upstream su origin, e collega node_modules. Non conta i
# rami in volo: è lavoro già aperto.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
collega() { [ -e "$1/apps/client/node_modules" ] || ln -s "$FUB_REPO/apps/client/node_modules" "$1/apps/client/node_modules"; }
if [ "${1:-}" = --apri ]; then
  b=${2:-}; [ -n "$b" ] || { echo "uso: nuovo.sh --apri <ramo> [cartella]"; exit 2; }
  w=$(worktree_di "$b"); [ -n "$w" ] && { collega "$w"; echo "$w (c'era già)"; exit 0; }
  d=$FUB_REPO/.claude/worktrees/${3:-${b##*/}}
  [ -e "$d" ] && { echo "la cartella $d esiste già, su un altro ramo: dagli un nome (fub apri $b <cartella>)"; exit 1; }
  git -C "$FUB_REPO" fetch -q origin "+refs/heads/$b:refs/remotes/origin/$b" 2>/dev/null
  if git -C "$FUB_REPO" rev-parse -q --verify "refs/heads/$b" > /dev/null; then
    git -C "$FUB_REPO" worktree add -q "$d" "$b" || exit 1
    git -C "$FUB_REPO" rev-parse -q --verify "refs/remotes/origin/$b" > /dev/null && ! git -C "$d" rev-parse -q --verify '@{upstream}' > /dev/null 2>&1 &&
      git -C "$d" branch -q --set-upstream-to "origin/$b"
  elif git -C "$FUB_REPO" rev-parse -q --verify "refs/remotes/origin/$b" > /dev/null; then
    git -C "$FUB_REPO" worktree add -q --track -b "$b" "$d" "origin/$b" || exit 1
  else echo "il ramo $b non c'è, né qui né su origin: fub nuovo $b"; exit 1; fi
  collega "$d"
  a=$(git -C "$d" rev-list --count '@{upstream}..HEAD' 2>/dev/null); i=$(git -C "$d" rev-list --count 'HEAD..@{upstream}' 2>/dev/null)
  echo "$d ($(git -C "$d" rev-parse --short HEAD); da spingere ${a:-?}, da prendere ${i:-?}; dietro a main di $(git -C "$d" rev-list --count HEAD..origin/main))"
  exit 0
fi
b=$1; [ -n "$b" ] || { echo "uso: nuovo.sh <ramo> [cartella]"; exit 2; }
if p=$(in_pausa) && [ "${FORZA:-}" != 1 ]; then echo "lavoro nuovo in pausa: $p (FORZA=1 se il manutentore l'ha chiesto)"; exit 1; fi
if [ "${FORZA:-}" != 1 ]; then
  volo=0
  for n in $(cd "$FUB_REPO" && gh pr list --author @me --json number,isDraft -q '.[] | select(.isDraft | not) | .number'); do
    [ -f "$FUB_STATO/approvate/$n" ] || volo=$((volo + 1))
  done
  for c in "$FUB_STATO/coda/"*.conf; do [ -f "$c" ] && ! grep -q '^LETTO=.' "$c" && volo=$((volo + 1)); done
  [ "$volo" -ge "${FUB_MAX_AREE:-3}" ] && { echo "già $volo rami in volo non ancora approvati (PR aperte e coda), il tetto è ${FUB_MAX_AREE:-3}: finiscine uno prima (FORZA=1 per una correzione che sblocca le altre)"; exit 1; }
fi
git -C "$FUB_REPO" fetch -q origin main
git -C "$FUB_REPO" rev-parse -q --verify "refs/heads/$b" > /dev/null && { echo "il ramo $b esiste già: $(worktree_di "$b")"; exit 1; }
git -C "$FUB_REPO" ls-remote --exit-code --heads origin "$b" > /dev/null && { echo "il ramo $b esiste già su origin"; exit 1; }
d=$FUB_REPO/.claude/worktrees/${2:-${b##*/}}
[ -e "$d" ] && { echo "la cartella $d esiste già"; exit 1; }
git -C "$FUB_REPO" worktree add -q --no-track -b "$b" "$d" origin/main || exit 1
collega "$d"
evento "ramo nuovo $b"
echo "$d (da main $(git -C "$d" rev-parse --short HEAD); PR mie aperte: $(mie_pr)/$FUB_MAX_PR)"
