#!/bin/bash
# stallo.sh [--avvia | --stato | --prova]: dice al manutentore che il lavoro è
# fermo e nessuno se n'è accorto. Gira da solo (lo accende chi accende il
# custode), fuori dalla sessione dell'agente: se la sessione muore, o resta
# appesa, dentro non c'è più niente che possa avvisare (il 2026-12-18 è caduta
# con la connessione ssh da cui era partita, e il lavoro è rimasto fermo sei
# ore e mezza).
#
# Ogni FUB_STALLO_PASSO secondi (5 minuti) guarda l'ultimo segno di vita:
# l'ultima riga scritta nelle conversazioni di Claude Code di questo repo.
# Il lavoro è fermo quando insieme:
# - non c'è pausa (pausa.sh), e il custode non è stato spento apposta;
# - c'è da fare: righe di «In coda» senza un ramo, o PR aperte;
# - il silenzio dura da FUB_STALLO_MIN minuti (45). Se una sveglia aspetta e la
#   casella è vuota la sessione attende a ragione (la CI, il custode): allora
#   il limite è di 4 volte tanto, per la sessione appesa.
# L'avviso, uno per silenzio, è una notifica del desktop sulle macchine del
# manutentore (FUB_AVVISA_SU: nomi ssh, di serie il cluster e il portatile);
# una macchina spenta lo riceve quando si riaccende, se il lavoro è ancora
# fermo. Niente servizi esterni. Non riavvia la sessione: `claude --bg --resume`
# lo saprebbe fare, ma una sessione solo appesa ne avrebbe due sugli stessi
# rami, senza nessuno davanti.
# --avvia lo stacca, se non gira già; --stato dice che cosa vede adesso;
# --prova manda una notifica di prova.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
S=$FUB_STATO; pidf=$S/stallo.pid; visto=$S/stallo
vivo() { processo_vivo stallo > /dev/null; }

# Secondi da epoca dell'ultima riga scritta in una conversazione di questo repo
# o di un suo worktree; 0 se non ce n'è.
ultimo_segno() {
  local c=${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects
  find "$c" -mindepth 2 -maxdepth 2 -name '*.jsonl' -path "$c/$(sed 's/[^A-Za-z0-9]/-/g' <<<"$FUB_REPO")*" -printf '%T@\n' 2>/dev/null |
    sort -n | tail -n 1 | cut -d. -f1 | grep . || echo 0
}
# Una sessione di Claude Code aperta in questo repo.
sessione_aperta() {
  local p
  for p in $(pgrep -x claude); do
    case $(readlink "/proc/$p/cwd" 2>/dev/null)/ in "$FUB_REPO"/*) return 0 ;; esac
  done
  return 1
}
da_fare() {
  local righe pr
  righe=$("$FUB_DIR/area.sh" --conta 2>/dev/null); pr=$(mie_pr 2>/dev/null)
  [ "${righe:-0}" -gt 0 ] || [ "${pr:-0}" -gt 0 ] || return 1
  echo "${pr:-?} PR aperte, ${righe:-?} righe in coda senza un ramo"
}

# Esito 0 se il lavoro è fermo: ne stampa il messaggio. Prima le cose di
# questa macchina; GitHub solo a silenzio già lungo.
fermo() { # <ultimo segno>
  local min limite=${FUB_STALLO_MIN:-45} cosa perche
  in_pausa > /dev/null && return 1
  custode_fermato > /dev/null && return 1
  [ "$1" -gt 0 ] || return 1
  min=$(( ($(date +%s) - $1) / 60 ))
  if processo_vivo sveglia > /dev/null && [ ! -s "$S/casella" ]; then limite=$((limite * 4)); fi
  [ "$min" -ge "$limite" ] || return 1
  cosa=$(da_fare) || return 1
  if sessione_aperta; then perche="la sessione è aperta ma non scrive"; else perche="la sessione è chiusa"; fi
  echo "Nessun segno dell'agente da $min minuti ($perche). Da fare: $cosa. Si riparte aprendo la sessione nella cartella di Fub e scrivendo «riprendi»."
}

# Una notifica del desktop su una macchina; esito 0 se è arrivata. Dove manca
# notify-send la chiede al bus di sessione.
notifica() { # <macchina> <titolo> <testo>
  timeout 25 ssh -n -o BatchMode=yes -o ConnectTimeout=6 "$1" "t=$(printf %q "$2"); x=$(printf %q "$3")
    export DBUS_SESSION_BUS_ADDRESS=\${DBUS_SESSION_BUS_ADDRESS:-unix:path=/run/user/\$(id -u)/bus}
    if command -v notify-send > /dev/null; then notify-send -a Fub -u critical \"\$t\" \"\$x\"
    else gdbus call --session --dest org.freedesktop.Notifications --object-path /org/freedesktop/Notifications \
      --method org.freedesktop.Notifications.Notify Fub 0 '' \"\$t\" \"\$x\" '[]' '{\"urgency\": <byte 2>}' 0; fi" > /dev/null 2>&1
}
# Nel local mode il cluster è spento: resta il portatile (questa macchina non
# ha un desktop).
macchine() {
  if cluster_qui; then echo "${FUB_AVVISA_SU_LOCALE-${FUB_LAPTOP:-}}"; else echo "${FUB_AVVISA_SU-${FUB_CLUSTER:-} ${FUB_LAPTOP:-}}"; fi
}

# Un giro. $visto tiene il silenzio già detto: l'ultimo segno, poi le macchine
# che hanno avuto l'avviso; un segno nuovo lo fa ripartire.
giro() {
  local segno testo m prima
  segno=$(ultimo_segno)
  testo=$(fermo "$segno") || return 0
  read -r prima 2>/dev/null < "$visto"
  if [ "${prima%% *}" != "$segno" ]; then
    echo "$segno" > "$visto"
    evento "DA VEDERE lavoro fermo: $testo"
    "$FUB_DIR/telemetria.sh" registra stallo minuti=$(( ($(date +%s) - segno) / 60 )) > /dev/null 2>&1
  fi
  for m in $(macchine); do
    grep -qxF "$m" "$visto" && continue
    notifica "$m" "Fub: il lavoro è fermo" "$testo" && echo "$m" >> "$visto"
  done
}

case ${1:-} in
  --avvia)
    vivo || setsid nohup "$FUB_DIR/stallo.sh" > "$FUB_LOG/stallo.out" 2>&1 < /dev/null & ;;
  --stato)
    s=$(ultimo_segno)
    echo "ultimo segno dell'agente: $(date -d "@$s" '+%F %H:%M'); $(vivo && echo "l'avviso gira (pid $(cat "$pidf"))" || echo "l'avviso NON gira"); macchine: $(macchine)"
    fermo "$s" || echo "il lavoro non è fermo, o la pausa lo tiene fermo" ;;
  --prova)
    for m in $(macchine); do
      notifica "$m" "Fub" "Prova: così arriva l'avviso quando il lavoro resta fermo." && echo "$m: arrivata" || echo "$m: NON arrivata"
    done ;;
  "")
    vivo && exit 0
    echo $$ > "$pidf"; trap '[ "$(cat "$pidf" 2>/dev/null)" = $$ ] && rm -f "$pidf"' EXIT
    # Finisce col custode spento apposta: chi lo riaccende riaccende anche lui.
    while ! custode_fermato > /dev/null; do giro; sleep "${FUB_STALLO_PASSO:-300}"; done ;;
  *) echo "uso: stallo.sh [--avvia | --stato | --prova]"; exit 2 ;;
esac
