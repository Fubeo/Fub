#!/bin/bash
# pausa.sh [on "motivo" | off]: il manutentore ha fermato il lavoro nuovo
# (solo le PR aperte e le loro CI) o l'ha fatto ripartire. nuovo.sh rifiuta un
# ramo nuovo durante la pausa; stato.sh la mostra. Senza argomenti dice lo stato.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
case ${1:-} in
  on) echo "${2:-ferma dal manutentore} (dal $(date +%F))" > "$FUB_STATO/pausa"; echo "pausa: $(in_pausa)" ;;
  off) rm -f "$FUB_STATO/pausa"; echo "pausa tolta"
    m=$(custode_fermato) && echo "il custode è ancora spento apposta ($m): fub custode lo riaccende" ;;
  "") p=$(in_pausa) && echo "pausa: $p" || echo "nessuna pausa" ;;
  *) echo "uso: pausa.sh [on \"motivo\" | off]"; exit 2 ;;
esac
