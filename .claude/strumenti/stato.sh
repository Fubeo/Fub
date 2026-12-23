#!/bin/bash
# stato.sh: il quadro in una schermata, da guardare a inizio sessione o dopo
# una compattazione: pausa, custode (acceso o spento, ultimi fatti), PR aperte
# e in coda, worktree (modifiche non salvate, commit non spinti, già in main),
# cluster libero o occupato, disco qui e là. --breve (il gancio d'inizio
# sessione e dopo ogni compattazione): niente cluster, solo i worktree con
# qualcosa da dire; in fondo la telemetria delle ultime 24 ore e la riga delle
# azioni di fub.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
breve=0; [ "${1:-}" = --breve ] && breve=1
p=$(in_pausa) && echo "PAUSA del lavoro nuovo: $p"
if pid=$(processo_vivo custode); then
  echo "custode acceso (pid $pid)"; "$FUB_DIR/stallo.sh" --avvia
elif m=$(custode_fermato); then
  echo "custode SPENTO APPOSTA: $m. Non si riaccende da solo: fub custode, quando il motivo non vale più"
elif [ $breve = 1 ]; then
  # Inizio sessione o dopo una compattazione: il custode si riaccende da solo
  # (unisce e allinea anche durante una pausa).
  accendi_custode; echo "custode era spento: riacceso ($(processo_vivo custode))"
else echo "custode SPENTO: fub custode lo accende"; fi
# Una sessione partita da una connessione ssh nuda muore con lei, e il lavoro
# resta fermo finché qualcuno non se ne accorge.
p=$$
while [ "${p:-1}" -gt 1 ]; do
  case $(ps -o comm= -p "$p") in
    sshd*) echo "SESSIONE LEGATA ALLA CONNESSIONE: se l'ssh cade, il lavoro si ferma. Dillo al manutentore: va aperta dentro tmux (o un terminale che resta)"; break ;;
  esac
  p=$(ps -o ppid= -p "$p" | tr -d ' ')
done
# Claude Code legge istruzioni, skill e impostazioni dalla cartella principale:
# se non ha quelle di main (il custode la porta avanti con FUB_SEGUI_MAIN=1),
# la sessione lavora con regole vecchie.
if git -C "$FUB_REPO" rev-parse -q --verify origin/main > /dev/null &&
   ! git -C "$FUB_REPO" diff --quiet HEAD origin/main -- CLAUDE.md AGENTS.md .claude/skills .claude/settings.json 2>/dev/null; then
  echo "ISTRUZIONI VECCHIE: la cartella principale ($(git -C "$FUB_REPO" log -1 --format='%h del %cs')) non ha CLAUDE.md, AGENTS.md, skill o impostazioni di main: dillo al manutentore"
fi
for f in "$FUB_STATO"/rimandati/*; do
  [ -f "$f" ] && echo "invio rimandato a fine CI: $(basename "$f") ($(cut -d' ' -f2- "$f"))"
done
[ -s "$FUB_STATO/casella" ] && echo "CASELLA: $(grep -cx -- '--' "$FUB_STATO/casella") avvisi da vedere (casella.sh)"
[ -f "$FUB_STATO/eventi.log" ] && tail -n 6 "$FUB_STATO/eventi.log" | sed 's/^/  /'
echo "--- PR"; "$FUB_DIR/pr.sh"
q=$("$FUB_DIR/coda.sh"); [ -n "$q" ] && { echo "--- in coda"; echo "$q"; }
echo "--- worktree"
git -C "$FUB_REPO" fetch -q origin main
innesta
git -C "$FUB_REPO" worktree list --porcelain |
  awk '/^worktree /{w = substr($0, 10)} /^branch /{print w "\t" substr($0, 19)}' | grep '/\.claude/worktrees/' |
  { altri=0
  while IFS=$'\t' read -r w b; do
    s=""; m=$(git -C "$w" status --porcelain --untracked-files=no | wc -l)
    [ "$m" -gt 0 ] && s="$s non-salvati=$m"
    # i worktree degli agenti di altre sessioni: in breve solo un conto, se non hanno modifiche
    case "$(basename "$w")" in agent-*) [ $breve = 1 ] && [ "$m" = 0 ] && { altri=$((altri + 1)); continue; } ;; esac
    if a=$(git -C "$w" rev-list --count '@{upstream}..HEAD' 2>/dev/null); then
      [ "$a" -gt 0 ] && s="$s NON-SPINTI=$a"
    else s="$s senza-upstream"; fi
    git -C "$FUB_REPO" for-each-ref --format='%(upstream:track)' "refs/heads/$b" | grep -q gone && s="$s remoto-tolto"
    git -C "$w" merge-base --is-ancestor HEAD origin/main && [ "$(git -C "$w" rev-parse HEAD)" != "$(git -C "$w" rev-parse origin/main)" ] && s="$s in-main"
    [ $breve = 1 ] && [ -z "$s" ] && continue
    printf '%-22s %-34s%s\n' "$(basename "$w")" "$b" "$s"
  done
  [ "$altri" -gt 0 ] && echo "($altri worktree agent-* di altre sessioni senza modifiche: stato.sh li elenca)"; }
# Quello che la pulizia del giorno non ha tolto perché porta commit che main
# non ha: lo decide chi l'ha creato, o il manutentore.
[ -s "$FUB_STATO/pulizia-da-decidere" ] &&
  echo "($(wc -l < "$FUB_STATO/pulizia-da-decidere") worktree o rami fermi con commit che main non ha: $FUB_STATO/pulizia-da-decidere)"
if [ -n "${FUB_CLUSTER:-}" ] && [ $breve = 0 ]; then
  if cluster_qui; then echo "--- corsie (local mode: su questa macchina)"; else echo "--- cluster"; fi
  q=(timeout 20 ssh -o ConnectTimeout=8 "$FUB_CLUSTER"); cluster_qui && q=(timeout 20 bash -c)
  "${q[@]}" 'flock -n /tmp/fub-strumenti-cluster.lock true && l=libero || l=occupato
    flock -n /tmp/fub-strumenti-leggero.lock true && g=libera || g=occupata
    flock -n /tmp/fub-strumenti-lungo.lock true && u=libera || u=occupata
    echo "corsia pesante $l, leggera $g, lunga $u, processi pesanti: $(pgrep -fc "[v]itest|[c]argo |[r]ustc|[p]laywright|[t]sc -p") disco: $(df -h ~ | awk "NR==2{print \$4}") liberi"' 2>&1 | tail -n 1
fi
echo "--- disco qui: $(df -h / | awk 'NR == 2 {print $4}') liberi, log: $(df -h "$FUB_LOG" | awk 'NR == 2 {print $4}') liberi"
[ $breve = 1 ] && timeout 20 "$FUB_DIR/telemetria.sh" breve 2>/dev/null
# Le azioni degli strumenti, una riga: dopo una compattazione è qui che
# l'agente le ritrova (fub da solo le spiega).
[ $breve = 1 ] && echo "--- azioni (fub <azione>; fub da solo le spiega): nuovo apri statici invia allinea · pr rossi rilancia leggi foto approva unisci coda dipende · area, area aggiungi · prova cl deb app-vera simulatore · stato casella sveglia custode pausa pulisci telemetria"
