#!/bin/bash
# sveglia.sh: da lanciare in background (run_in_background) prima di chiudere
# un turno; finisce, e così sveglia l'agente, quando c'è qualcosa per lui.
# Il custode, lanciato staccato o da un'altra sessione, non sveglia nessuno, e
# gli avvisi della casella aspettano che qualcuno la apra: senza questa
# attesa un'agente ferma lascia PR verdi non lette e rossi non rilanciati per
# tutta la notte (2026-12-12).
#
# Finisce quando:
# - la casella non è vuota: aspetta ancora FUB_CUSTODE_RACCOLTA secondi (10
#   minuti di serie), come il custode, così un risveglio porta più avvisi;
# - il custode non gira più (si è fermato per l'urgente, o è caduto);
# - sono passate FUB_SVEGLIA_MAX secondi (8 ore).
# Guarda solo file di questa macchina, un controllo al minuto: niente GitHub.
# Il gancio di fine turno (hook-mai-aspettare-ci.sh) blocca la chiusura se il
# custode gira e una sveglia no. Una sola sveglia alla volta: se ce n'è già
# una viva, la nuova se ne va subito e dice di quale si tratta (fermare la
# vecchia sveglierebbe la sessione che l'ha lanciata).
. "$(dirname "$(readlink -f "$0")")/comune.sh"
S=$FUB_STATO; mkdir -p "$S"
pidf=$S/sveglia.pid
vecchio=$(cat "$pidf" 2>/dev/null)
if [ -n "$vecchio" ] && [ "$vecchio" != $$ ] && tr '\0' '\n' <"/proc/$vecchio/cmdline" 2>/dev/null | grep -q 'sveglia\.sh$'; then
  echo "sveglia già in attesa (pid $vecchio)"; exit 0
fi
echo $$ > "$pidf"
trap '[ "$(cat "$pidf" 2>/dev/null)" = $$ ] && rm -f "$pidf"' EXIT
# Ogni risveglio lascia una riga di telemetria (quanti al giorno, per cosa).
risveglio() { "$FUB_DIR/telemetria.sh" registra sveglia motivo="$1" attesa=$(( $(date +%s) - inizio )) > /dev/null 2>&1; }
inizio=$(date +%s)
custode_vivo() {
  local p; p=$(cat "$S/custode.pid" 2>/dev/null)
  [ -n "$p" ] && tr '\0' '\n' <"/proc/$p/cmdline" 2>/dev/null | grep -q 'custode\.sh$'
}
fine=$(( $(date +%s) + ${FUB_SVEGLIA_MAX:-28800} )); primo=0
while [ "$(date +%s)" -lt "$fine" ]; do
  if [ ! -s "$S/casella" ]; then
    primo=0   # svuotata da qualcuno: la raccolta riparte dal prossimo avviso
  else
    [ $primo = 0 ] && primo=$(date +%s)
    if [ $(( $(date +%s) - primo )) -ge "${FUB_CUSTODE_RACCOLTA:-600}" ]; then
      risveglio casella
      echo "sveglia: $(grep -cx -- '--' "$S/casella") avvisi nella casella (casella.sh)"; exit 0
    fi
  fi
  sleep 60
  # Dopo l'attesa: un custode appena lanciato ha il tempo di scrivere il pid.
  custode_vivo || { risveglio custode-fermo; echo "sveglia: il custode non gira più (ultimi fatti: tail $S/eventi.log)"; tail -n 5 "$S/eventi.log" 2>/dev/null; exit 0; }
done
risveglio scaduta
if [ -s "$S/casella" ]; then
  echo "sveglia: $(grep -cx -- '--' "$S/casella") avvisi nella casella (casella.sh)"
else
  echo "sveglia: $(( ${FUB_SVEGLIA_MAX:-28800} / 3600 )) ore senza avvisi"
fi
