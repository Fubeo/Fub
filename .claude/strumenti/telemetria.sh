#!/bin/bash
# telemetria.sh: i controlli automatici sul flusso di lavoro. Misurano quanto
# durano le operazioni (cluster, CI, PR, risvegli e costo dell'agente) e
# quanto rendono i controlli automatici, per capire dove accelerare senza
# perdere qualità. Non fermano e non svegliano nessuno: scrivono in
# $FUB_STATO/telemetria/ e il rapporto in $FUB_LOG.
#   telemetria.sh registra <tipo> chiave=valore...  una riga (cl.sh, sveglia.sh)
#   telemetria.sh raccogli      GitHub (corse della CI coi loro job e i passi
#                               dei job lunghi, le prove rosse lette dai
#                               registri dei job caduti, PR chiuse coi loro
#                               file), registri di Claude Code (chiamate e
#                               token per giorno; quanto riempiono il contesto
#                               i comandi: telemetria_contesto.py), tempi di
#                               main nell'app vera
#                               (cluster)
#   telemetria.sh rapporto [g]  il quadro degli ultimi [g] giorni (1) e «dove
#                               intervenire»
#   telemetria.sh breve         tre righe delle ultime 24 ore (stato.sh --breve)
#   telemetria.sh giornaliero   raccogli; dopo le 7, una volta al giorno, il
#                               rapporto in $FUB_LOG/telemetria-<data>.md,
#                               annotato negli eventi (il custode, ogni ora, in
#                               background)
. "$(dirname "$(readlink -f "$0")")/comune.sh"
export FUB_STATO FUB_LOG FUB_REPO FUB_DIR FUB_CLUSTER="${FUB_CLUSTER:-}"
exec python3 "$FUB_DIR/telemetria.py" "$@"
