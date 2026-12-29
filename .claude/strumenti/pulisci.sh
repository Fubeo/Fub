#!/bin/bash
# pulisci.sh [--via]: i worktree e i rami che non servono più, qui e su
# GitHub. Senza --via li elenca soltanto; con --via li toglie, salvando prima
# in un bundle i rami locali che toglie, e svuota i log vecchi degli strumenti.
# Il custode lo lancia una volta al giorno, e una volta l'ora quando il disco
# del repo cala.
#
# Si toglie da sé soltanto ciò che è già tutto in main, in tre casi:
# - un worktree pulito (il collegamento a node_modules non conta) e non
#   bloccato da un processo vivo, il cui ramo non è su GitHub e ha il lavoro in
#   main: subito se il ramo remoto è appena sparito con l'unione e la punta è
#   in main; altrimenti dopo FUB_PULIZIA_GIORNI giorni (7) senza attività;
# - un ramo locale senza worktree e senza remoto, col lavoro in main e fermo da
#   quei giorni (un giorno, se è antenato di main);
# - un ramo su GitHub senza PR aperta, antenato di main e fermo da quei giorni
#   (una PR chiusa senza --delete-branch, una prova): niente si perde, i suoi
#   commit sono in main. FUB_PULIZIA_GITHUB=0 lo spegne.
# «Antenata di main» vale anche per un ramo unito in un commit solo: la sua
# testa è scritta in quel commit, e i suoi commit restano nel repo
# (refs/fub/innesti: innesta, comune.sh). Se l'innesto manca, il ramo conta
# come non unito.
# «Il lavoro in main» vuol dire: la punta è antenata di main, oppure unirla
# adesso non cambierebbe main di una riga, oppure ogni commit in più ha la
# stessa patch di uno di main (git cherry) e nessuno è un'unione, che può
# portare correzioni sue. Un titolo uguale non basta. Il tempo di attività è il più recente fra l'ultimo
# commit, l'ultimo movimento del ramo e l'indice del worktree: un worktree
# appena creato da main non è mai candidato.
#
# Il resto non si tocca e, se è fermo da quei giorni, finisce fra le cose da
# decidere ($FUB_STATO/pulizia-da-decidere, che stato.sh conta): un ramo con
# commit che main non ha, un piano coi passi tutti fatti, un ramo su GitHub
# di una PR chiusa che porta altro. Mai toccati: main, i rami di
# FUB_PULIZIA_TIENI (anteprima/*), un ramo con una PR aperta, i piani su
# GitHub, un worktree con modifiche o bloccato da un processo vivo.
# Ogni bundle sta in FUB_ARCHIVIO (~/.cache/fub-archivio-rami) per 90 giorni:
# `git fetch <bundle> <ramo>:<ramo>` riporta un ramo tolto.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
via=${1:-}
giorni=${FUB_PULIZIA_GIORNI:-7}
archivio=${FUB_ARCHIVIO:-$HOME/.cache/fub-archivio-rami}
tieni=${FUB_PULIZIA_TIENI:-^(main|anteprima/.*)$}
R=$FUB_REPO
g() { git -C "$R" "$@"; }
g fetch -q --prune origin
innesta
prima=$(df -h "$R" | awk 'NR == 2 {print $4}')
adesso=$(date +%s)
fermo=$((adesso - giorni * 86400))
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
: > "$tmp/decidi"; : > "$tmp/refs"; : > "$tmp/via-wt"; : > "$tmp/via-rami"; : > "$tmp/via-remoti"

# Vero se il lavoro di <ref> è già in main (vedi sopra).
dentro() {
  g merge-base --is-ancestor "$1" origin/main && return 0
  local t
  t=$(unita_in_main "$1") && [ "$t" = "$(g rev-parse 'origin/main^{tree}')" ] && return 0
  t=$(g rev-list --merges --count "origin/main..$1") && [ "$t" = 0 ] &&
    t=$(g cherry origin/main "$1") && ! grep -q '^+' <<<"$t"
}
# Nel bundle va ciò che è in main solo come contenuto: i commit degli antenati
# di main, e quelli dei rami uniti in un commit solo, restano nel repo da sé.
da_salvare() { g merge-base --is-ancestor "$1" origin/main || echo "refs/heads/$1" >> "$tmp/refs"; }
# L'ultima attività di un ramo locale, e del suo worktree se c'è (secondi).
attivo() {
  local t
  t=$( { g log -1 --format=%ct "refs/heads/$1" 2>/dev/null
         g log -g -1 --format=%ct "refs/heads/$1" 2>/dev/null
         [ -n "${2:-}" ] && stat -c %Y "$(git -C "$2" rev-parse --git-dir)/index" 2>/dev/null
       } | sort -n | tail -n 1)
  echo "${t:-0}"
}
remoto() { g rev-parse -q --verify "refs/remotes/origin/$1" > /dev/null; }
giorni_da() { echo $(( (adesso - $1) / 86400 )); }
decidi() { echo "decidi $1" | tee -a "$tmp/decidi"; }

# I worktree (tranne la cartella principale).
g worktree list --porcelain | awk -v r="$R" '
  /^worktree /{w = substr($0, 10); b = "(staccato)"; l = 0}
  /^branch /{b = substr($0, 19)}
  /^locked/{l = 1}
  /^$/{if (w != r) print w "\t" b "\t" l}
  END{if (w != "" && w != r) print w "\t" b "\t" l}' | sort -u > "$tmp/wt"
while IFS=$'\t' read -r w b l; do
  n=$(basename "$w")
  [ -d "$w" ] || continue
  t=$(git -C "$w" status --porcelain 2>/dev/null) || { echo "resta  $n ($b): stato non leggibile"; continue; }
  if [ -n "$(grep -vx '?? apps/client/node_modules' <<<"$t")" ]; then
    echo "resta  $n ($b): modifiche nel worktree"; continue
  fi
  if [ "$l" = 1 ]; then
    p=$(grep -o 'pid [0-9]*' "$(git -C "$w" rev-parse --git-dir)/locked" 2>/dev/null | awk '{print $2}')
    if [ -z "$p" ] || kill -0 "$p" 2>/dev/null; then echo "resta  $n ($b): bloccato${p:+ dal processo vivo $p}"; continue; fi
  fi
  if [ "$b" = "(staccato)" ]; then
    t=$(stat -c %Y "$(git -C "$w" rev-parse --git-dir)/index" 2>/dev/null || echo "$adesso")
    [ "$t" -ge "$fermo" ] && continue
    if git -C "$w" merge-base --is-ancestor HEAD origin/main; then echo "$w	$b" >> "$tmp/via-wt"; echo "via    $n (staccato, in main)"
    else decidi "$n: worktree staccato con commit che main non ha, fermo da $(giorni_da "$t") giorni"; fi
    continue
  fi
  [[ $b =~ $tieni ]] && continue
  remoto "$b" && continue
  t=$(attivo "$b" "$w")
  if g for-each-ref --format='%(upstream:track)' "refs/heads/$b" | grep -q gone &&
     git -C "$w" merge-base --is-ancestor HEAD origin/main; then
    echo "$w	$b" >> "$tmp/via-wt"; echo "via    $n ($b): unito, ramo remoto tolto"
  elif [ "$t" -lt "$fermo" ]; then
    if dentro "$b"; then echo "$w	$b" >> "$tmp/via-wt"; da_salvare "$b"; echo "via    $n ($b): lavoro in main, fermo da $(giorni_da "$t") giorni"
    else decidi "$n ($b): commit che main non ha, fermo da $(giorni_da "$t") giorni"; fi
  fi
done < "$tmp/wt"

# I rami locali senza worktree.
cut -f2 "$tmp/wt" | sort -u > "$tmp/occupati"
g for-each-ref --format='%(refname:short)' refs/heads | grep -vxF -f "$tmp/occupati" |
  while read -r b; do
    [[ $b =~ $tieni ]] && continue
    remoto "$b" && continue
    t=$(attivo "$b")
    if g merge-base --is-ancestor "$b" origin/main; then
      [ "$t" -lt $((adesso - 86400)) ] && { echo "$b" >> "$tmp/via-rami"; echo "via    ramo $b: in main"; }
    elif [ "$t" -lt "$fermo" ]; then
      if dentro "$b"; then echo "$b" >> "$tmp/via-rami"; da_salvare "$b"; echo "via    ramo $b: lavoro in main, fermo da $(giorni_da "$t") giorni"
      else decidi "ramo $b: commit che main non ha, fermo da $(giorni_da "$t") giorni"; fi
    fi
  done

# I rami su GitHub.
if (cd "$R" && gh pr list --state open -L 200 --json headRefName -q '.[].headRefName') > "$tmp/aperte" 2> /dev/null; then
  g for-each-ref --format='%(refname:lstrip=3)	%(committerdate:unix)' refs/remotes/origin | grep -v '^HEAD	' |
    while IFS=$'\t' read -r b t; do
      [[ $b =~ $tieni ]] && continue
      grep -qxF -- "$b" "$tmp/aperte" && continue
      [ "$t" -ge "$fermo" ] && continue
      if [[ $b == piano/* ]]; then
        s=$(g show "origin/$b:PLAN.md" 2> /dev/null | grep -E '^\**Stato:?\**' || true)
        [ -n "$s" ] && ! grep -qv '\[x\]' <<< "$s" && decidi "GitHub $b: piano coi passi tutti fatti"
      elif g merge-base --is-ancestor "origin/$b" origin/main; then
        echo "$b" >> "$tmp/via-remoti"; echo "via    GitHub $b: in main, nessuna PR aperta"
      else decidi "GitHub $b: commit che main non ha, nessuna PR aperta, fermo da $(giorni_da "$t") giorni"
      fi
    done
else echo "resta  i rami su GitHub: gh non risponde"; fi

if [ "$via" != --via ]; then
  echo "(solo elenco: pulisci.sh --via per togliere)"
  exit 0
fi
# Prima il bundle di quello che main non ha come commit identici, poi via.
mkdir -p "$archivio"
if [ -s "$tmp/refs" ]; then
  b="$archivio/$(date +%F-%H%M%S)-$$.bundle"
  # Con la storia com'è: un bundle che contasse sugli innesti si aprirebbe solo qui.
  # shellcheck disable=SC2046
  git_vero bundle create -q "$b" $(sort -u "$tmp/refs") ^origin/main 2> /dev/null && git_vero bundle verify -q "$b" > /dev/null 2>&1 ||
    { rm -f "$b"; echo "bundle non riuscito, non tolgo niente: $b"; exit 1; }
fi
tolti=0
# Fra l'elenco e adesso un ramo può aver preso un commit: si riguarda prima di toglierlo.
ancora() { g merge-base --is-ancestor "$1" origin/main || dentro "$1" || { echo "resta  $1: ha un commit nuovo"; false; }; }
while IFS=$'\t' read -r w b; do
  [ "$b" = "(staccato)" ] || ancora "$b" || continue
  f="$(git -C "$w" rev-parse --git-dir 2> /dev/null)/locked"
  [ -f "$f" ] && g worktree unlock "$w"
  [ -L "$w/apps/client/node_modules" ] && unlink "$w/apps/client/node_modules"
  g worktree remove "$w" && tolti=$((tolti + 1)) && echo "tolto  $(basename "$w")"
  [ "$b" != "(staccato)" ] && g branch -D -q "$b" 2> /dev/null
done < "$tmp/via-wt"
while read -r b; do ancora "$b" && g branch -D -q "$b" && tolti=$((tolti + 1)) && echo "tolto  ramo $b"; done < "$tmp/via-rami"
if [ "${FUB_PULIZIA_GITHUB:-1}" != 0 ]; then
  while read -r b; do
    g merge-base --is-ancestor "origin/$b" origin/main && g push -q --force-with-lease="refs/heads/$b:$(g rev-parse "origin/$b")" origin --delete "$b" 2> /dev/null &&
      tolti=$((tolti + 1)) && echo "tolto  GitHub $b"
  done < "$tmp/via-remoti"
fi
g worktree prune
find "$archivio" -maxdepth 1 -name '*.bundle' -mtime +90 -delete 2> /dev/null
find "$FUB_LOG" -maxdepth 1 \( -name 'statici.*' -o -name 'foto-*' \) -mtime +2 -exec rm -rf {} + 2> /dev/null
cp "$tmp/decidi" "$FUB_STATO/pulizia-da-decidere"
[ "$tolti" -gt 0 ] && evento "pulizia: tolti $tolti fra worktree e rami, da decidere $(wc -l < "$tmp/decidi") (pulisci.sh)"
echo "disco: $prima → $(df -h "$R" | awk 'NR == 2 {print $4}') liberi; da decidere: $(wc -l < "$tmp/decidi")"
