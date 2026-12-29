#!/bin/bash
# Hook PreToolUse (Bash) della macchina del manutentore, installato come
# ~/.claude/hooks/fub-guardia.sh: ferma, prima che parta, un comando che
# romperebbe una regola del repo senza rimedio facile.
# - Un commit, una PR, un'issue o un commento con una firma o un trailer di
#   agente (Co-Authored-By, Claude-Session, «Generated with Claude Code»),
#   anche dentro il file del corpo (-F, --body-file, body=@).
# - `npm install`, che riscrive il lockfile: si usa `npm ci`.
# - Un comando git o gh scritto a mano che ha la sua azione negli strumenti
#   (`fub`, README in .claude/strumenti): una cartella di lavoro, main in un
#   ramo, un rilancio, un'unione, una PR. A mano si
#   saltano i passi che lo strumento fa sempre (node_modules, derivati del
#   tema, un rilancio solo, il controllo della riga di docs/TODO.md), e l'abitudine passa da una
#   compattazione all'altra. Il motivo dice quale azione usare; un caso che lo
#   strumento non copre si scrive con FUB_A_MANO=1 davanti e il perché nella
#   descrizione, e lo strumento si allarga.
# - Un file copiato a mano sul cluster (scp, rsync): resta là, e il
#   2026-12-20 ce n'erano 32 nella home del manutentore. `fub cl` lo manda, lo
#   esegue e lo toglie. Scaricare dal cluster resta libero.
# Esce 2 col motivo su stderr: Claude Code non lancia il comando e mostra il
# motivo all'agente. Gli altri comandi passano senza costo (un jq e pochi grep).
in=$(cat)
c=$(jq -r '.tool_input.command // ""' <<<"$in" 2>/dev/null)
cd "$(jq -r '.cwd // "."' <<<"$in")" 2>/dev/null || true
if grep -qE '(^|[;&|(]|[[:space:]])npm +(install|i|add)([[:space:]]|$)' <<<"$c"; then
  echo "npm install riscrive il lockfile: usa npm ci (AGENTS.md)." >&2; exit 2
fi
if ! grep -q 'FUB_A_MANO=1' <<<"$c"; then
  a=""
  # Solo dove comincia un comando: lo stesso testo dentro un grep, una stringa o
  # un file che si scrive non è il comando.
  p='(^|[;&(]|[^\\|]\||\|\||\$\()[[:space:]]*((then|do|else)[[:space:]]+)?([A-Z_]+=[^ ]+ +)*'
  if grep -qE "${p}git( +-C +[^ ]+)? +worktree +add" <<<"$c"; then a="fub nuovo <ramo> (ramo nuovo da main) o fub apri <ramo> (un ramo che c'è già)"
  elif grep -qE "${p}git( +-C +[^ ]+)? +merge( +[^;&|]*)? +origin/main" <<<"$c"; then a="fub allinea <ramo>"
  elif grep -qE "${p}gh +run +rerun" <<<"$c"; then a="fub rilancia <pr | main> [--dopo]"
  elif grep -qE "${p}gh +pr +merge" <<<"$c"; then a="fub unisci <pr>"
  elif grep -qE "${p}gh +pr +create" <<<"$c"; then a="fub invia, o fub coda"
  elif grep -qE "${p}gh +api +-X +PATCH +[^ ]*pulls/[0-9]+" <<<"$c"; then a="fub corpo <pr> <file>"
  fi
  cluster=$(sed -n 's/^FUB_CLUSTER=//p' "${FUB_STRUMENTI_CONF:-$HOME/.config/fub-strumenti.conf}" 2>/dev/null | tr -d "'\"" | head -1)
  if [ -z "$a" ] && [ -n "$cluster" ] &&
    grep -qE "${p}(scp|rsync) [^;&|]*[[:space:]\"']([a-z0-9_-]+@)?${cluster//./\\.}:[^[:space:];&|]*[[:space:]]*(\$|[;&|)]|[0-9]?>)" <<<"$c"; then
    a="fub cl [--leggero] [--con <file>]... <nome> <script>, che copia i file in una cartella a perdere, li esegue e li toglie"
  fi
  if [ -n "$a" ]; then
    echo "Questo ha la sua azione: $a (fub da solo le elenca). Se lo strumento non copre il caso, allargalo; solo se serve davvero a mano, FUB_A_MANO=1 davanti al comando e il perché nella descrizione." >&2
    exit 2
  fi
fi
grep -qE 'git( +-[cC] +[^ ]+)* +commit|gh +(pr|issue) +(create|edit|comment|review)|gh +api' <<<"$c" || exit 0
testo=$c
# Il percorso può stare fra virgolette, cominciare con ~ o con una variabile
# scritta nello stesso comando. Uno che non si risolve non si può leggere.
while read -r f; do
  f=${f//[\"\']/}
  campo= giri=0
  if [[ $f == *=@* ]]; then campo=1 f=${f#*=@}; fi
  # Due variabili che si nominano a vicenda non finirebbero mai.
  while ((giri++ < 20)) && [[ $f =~ \$\{?([A-Za-z_][A-Za-z0-9_]*)\}? ]]; do
    v=${BASH_REMATCH[1]} intero=${BASH_REMATCH[0]}
    if [ "$v" = HOME ]; then valore=$HOME
    else valore=$(grep -oE "(^|[[:space:];&|(])$v=(\"[^\"]*\"|'[^']*'|[^[:space:];&|]+)" <<<"$c" | tail -1 | sed -E "s/^[^=]*=//; s/[\"']//g"); fi
    [ -n "$valore" ] && [[ $valore != *"$v"* ]] || break
    f=${f/"$intero"/"$valore"}
  done
  f=${f/#\~\//$HOME/}
  if [ -f "$f" ]; then testo+=$'\n'"$(head -c 200000 "$f")"
  elif [[ $f == *\$* ]] && { [ -n "$campo" ] || ! grep -q 'gh  *api' <<<"$c"; }; then
    echo "Il file del corpo ($f) non si può leggere prima di spedirlo: scrivi il percorso intero nel comando." >&2
    exit 2
  fi
done < <(grep -oE '(-F|--body-file|--file)[= ]+([^ ;&|"'\'']|"[^"]*"|'\''[^'\'']*'\'')+' <<<"$c" | sed -E 's/^(-F|--body-file|--file)[= ]+//')
if grep -qiE 'co-authored-by|claude-session|generated with \[?claude code|claude\.ai/code/session' <<<"$testo"; then
  echo "Firma o trailer di agente in un commit, una PR, un'issue o un commento: vietati (AGENTS.md). Toglili dal messaggio o dal file del corpo." >&2
  exit 2
fi
exit 0
