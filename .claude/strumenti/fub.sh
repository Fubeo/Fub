#!/bin/bash
# fub.sh, installato anche come `fub` (installa.sh): un comando solo per tutti
# gli strumenti dell'agente. `fub` da solo elenca le azioni, ciascuna con il
# comando a mano che sostituisce; `fub <azione> [argomenti]` lancia lo
# strumento che la fa, con gli stessi argomenti. Gli strumenti restano script
# a sé: qui c'è solo il nome da ricordare, così dopo una compattazione basta
# `fub` per ritrovarli. Il gancio prima di ogni comando (hook-guardia.sh)
# ferma i comandi git e gh scritti a mano che hanno qui la loro azione.
d=$(dirname "$(readlink -f "$0")")

azioni() {
  cat <<'EOF'
fub <azione> [argomenti]: gli strumenti dell'agente (README in .claude/strumenti)

Un ramo
  nuovo <ramo> [cartella]          ramo nuovo da main, con la sua cartella   invece di git worktree add -b
  apri <ramo> [cartella]           la cartella di un ramo che c'è già        invece di git worktree add
  statici [cartella]               i controlli leggeri della CI, solo i rossi
  invia <cartella> "<msg>" [corpo.md "<titolo>"]
                                   commit e push, PR o coda                  invece di git commit/push, gh pr create
  allinea [--lascia] <ramo>...     main nel ramo, derivati del tema, push    invece di git merge origin/main

PR e CI
  pr                               una riga per PR aperta
  corpo <pr> <file> ["<titolo>"]   corpo (e titolo) della PR dal file        invece di gh api -X PATCH …/pulls/<n>
  rossi <pr>                       le righe d'errore dei job rossi
  rilancia <pr|main> [--dopo]      i job rossi, una volta; --dopo aspetta    invece di gh run rerun
                                   la fine della corsa (in background)
  leggi <pr | ramo>                il diff da leggere prima di unire
  chi-tocca <percorso>...          le PR e i rami in coda che cambiano già   invece di git diff ramo per ramo
                                   quei file, con le righe
  foto <pr> [ultima|<corsa>]       le foto del robot o del banco visivo
  approva <pr|ramo> [--foto] [--app-vera] [riga]
                                   commit letto: il custode unisce da verde
  unisci <pr> [riga]               unisce una PR pronta, controlla la riga   invece di gh pr merge
  coda [<ramo> "<titolo>" <corpo.md> | <ramo> --primo | <ramo> --via]
  dipende <pr> <da-pr>...          la PR aspetta che si uniscano altre
  dipende <pr> --manutentore "<cosa>" | --deciso
                                   la PR è ferma su una scelta del manutentore

Le aree (le righe di docs/TODO.md)
  area                             le righe di «In coda» senza ramo
  area "<testo>" <ramo>            il ramo fa la riga: la toglie dal suo TODO
  area aggiungi "<testo>" [sez.]   lavoro arrivato: riga nuova, PR da sola

Il lavoro pesante (sul cluster, o qui nel local mode)
  modo [cluster | local]          dove gira: il PC delle prove, o questa macchina
                                   coi tetti di memoria della conf del local mode
  prova <ramo> [--relativi | file...]    tsc e Vitest, corsia leggera
  cl [--leggero] [--con <file>]... <nome> <script> [righe] [-- argomenti]
                                   uno script bash, node o python: lo manda, lo
                                   esegue, riporta $FUB_LAVORO/esiti e non
                                   lascia niente là; i tempi nella pesante
  deb [ramo] · app-vera [--stato] <ramo> · simulatore [--stato] <ramo> · aggiorna-pc --stato
  aggiorna-laptop --installa|--stato|--spegni   l'app di main sul portatile, scaricata da chi la costruisce
  notte --installa|--ora|--stato|--spegni  i banchi dei tempi e il simulatore su main, ogni notte

La sessione
  stato [--breve] · casella · sveglia (in background)
  custode [ferma "motivo"]         lo accende staccato; ferma: resta spento, anche alla prossima sessione
  stallo --stato|--prova           l'avviso sul desktop quando il lavoro resta fermo (parte col custode)
  pausa [on "motivo" | off] · pulisci [--via] · installa [ref]
  telemetria rapporto|breve        i numeri del flusso di lavoro
  telemetria confronto [id|#pr] · cambio "<che cosa>" · spiega [misura] · difetto <ramo> "<che cosa>" --chi <chi>
  telemetria foglio, poi analisi   l'analisi del metodo: una lettura e una risposta
  env [-C <cartella>] <comando>    il comando con gli strumenti della macchina   invece di export PATH=…

Un caso che un'azione non copre: si allarga lo strumento, non lo si aggira.
EOF
}

a=${1:-}
case $a in
  ""|aiuto|-h|--help) azioni; exit 0 ;;
  apri) shift; exec "$d/nuovo.sh" --apri "$@" ;;
  area)
    shift
    if [ "${1:-}" = aggiungi ]; then shift; exec "$d/area.sh" --aggiungi "$@"; fi
    exec "$d/area.sh" "$@" ;;
  custode)
    shift
    case ${1:-} in --*) exec "$d/custode.sh" "$@" ;; esac
    . "$d/comune.sh"
    case ${1:-} in
      "")
        rm -f "$FUB_STATO/custode-fermo"
        if p=$(processo_vivo custode); then "$d/stallo.sh" --avvia; echo "custode già acceso (pid $p)"; exit 0; fi
        accendi_custode; echo "custode acceso (pid $(processo_vivo custode))" ;;
      ferma)
        # Il segno prima di tutto: il custode lo guarda prima di ogni PR, e
        # chi lo riaccende da solo (stato.sh) pure. Un giro a metà può star
        # unendo o allineando un ramo: si aspetta che finisca, non si tronca.
        [ -n "${2:-}" ] || { echo 'uso: fub custode ferma "<motivo>"'; exit 2; }
        echo "$2 (dal $(date '+%F %H:%M'))" > "$FUB_STATO/custode-fermo"
        evento "custode spento apposta: $2"
        for _ in $(seq 120); do
          p=$(processo_vivo custode) || break
          [ "$(ps -o comm= --ppid "$p" | sort -u)" = sleep ] && kill "$p" 2>/dev/null
          sleep 1
        done
        p=$(processo_vivo custode) && { echo "il custode (pid $p) sta finendo il suo giro, poi si spegne: non ne comincia un altro"; exit 1; }
        echo "custode spento: resta spento finché non lo riaccendi con fub custode" ;;
      *) echo 'uso: fub custode [ferma "<motivo>" | --prova]'; exit 2 ;;
    esac ;;
  comune|fub|hook-*) echo "$a non è un'azione"; echo; azioni; exit 2 ;;
  *)
    s=$d/$a.sh
    [ -f "$s" ] || { echo "azione sconosciuta: $a"; echo; azioni; exit 2; }
    shift; exec "$s" "$@" ;;
esac
