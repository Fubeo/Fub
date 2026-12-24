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
#                               i comandi: telemetria_contesto.py; chi lavorava,
#                               aspettava o rileggeva: telemetria_condizioni.py), tempi di
#                               main nell'app vera
#                               (cluster)
#   telemetria.sh rapporto [g]  il quadro degli ultimi [g] giorni (1) e «dove
#                               intervenire»
#   telemetria.sh confronto [id|#pr]   i cambi del modo di lavorare; di uno, i
#                               numeri prima e dopo con un verdetto
#                               (telemetria_assetti.py)
#   telemetria.sh cambio "<che cosa>" [voce=valore]... [--atteso "<misura> giù"]
#                               [--controllo <giorni>] [--quando "MM-GG HH:MM"]
#                               un cambio che nessun file dice; con --atteso è
#                               un esperimento
#   telemetria.sh spiega [misura]  fonte, calcolo, casi e limiti di un numero
#   telemetria.sh difetto <ramo> "<che cosa>" --chi <chi> [--dati] [--da <pr>]
#                               un difetto trovato, prima o dopo l'invio
#   telemetria.sh foglio [--ora]  il foglio dell'analisi del metodo
#   telemetria.sh analisi --bene … --costo … --togli …  la risposta
#                               (telemetria_metodo.py)
#   telemetria.sh appese        le corse della CI appese, per il custode
#   telemetria.sh prova         le prove di questi moduli, su dati finti
#   telemetria.sh taratura [--cerca]  quanto spesso il confronto sbaglia, coi
#                               cambi finti sui dati veri; --cerca propone le
#                               soglie (telemetria_taratura.py)
#   telemetria.sh breve         tre righe delle ultime 24 ore (stato.sh --breve)
#   telemetria.sh giornaliero   raccogli; dopo le 7, una volta al giorno, il
#                               rapporto in $FUB_LOG/telemetria-<data>.md,
#                               annotato negli eventi (il custode, ogni ora, in
#                               background)
. "$(dirname "$(readlink -f "$0")")/comune.sh"
export FUB_STATO FUB_LOG FUB_REPO FUB_DIR FUB_CONF FUB_MODO FUB_CLUSTER="${FUB_CLUSTER:-}"
# Le impostazioni che fanno un assetto (telemetria_assetti.py, VOCI_ENV), più i
# cloni delle corsie, di cui si annota solo se ci sono.
for v in FUB_MAX_AREE FUB_MAX_PR FUB_PROVA_AUTO FUB_APP_VERA FUB_SIMULATORE FUB_NOTTE FUB_CUSTODE_PASSO FUB_CUSTODE_RACCOLTA \
  FUB_VITEST_WORKERS FUB_LIMITI_PESANTE FUB_LIMITI_LEGGERA FUB_LIMITI_LUNGA \
  FUB_CLUSTER_CLONE FUB_CLUSTER_CLONE_LEGGERO FUB_CLUSTER_CLONE_LUNGO; do
  [ -n "${!v:-}" ] && export "${v?}"
done
# I commit dei rami uniti in un commit solo, per chi misura le PR.
case ${1:-} in raccogli|giornaliero) innesta ;; esac
exec python3 "$FUB_DIR/telemetria.py" "$@"
