#!/bin/bash
# notte.sh: la notte su main, sul cluster (il PC Debian del manutentore). Una
# volta per notte, se main è cambiato: i banchi dei tempi del frontend sulla
# testa di main e il confronto col simulatore di tutte le aree, in tutte e
# due le luci. I numeri si confrontano con la mediana delle cinque notti
# prima: un numero più lento due notti di fila, una differenza nuova dal
# simulatore o un banco che non arriva in fondo vanno negli allarmi del PC
# ($HOME/.local/opt/fub/allarmi), che il custode porta nella casella. Poi il
# giro lungo nell'app vera, circa un'ora di aperture e chiusure: la memoria o
# gli elementi della pagina che crescono giro dopo giro vanno negli allarmi. Poi i
# rossi a caso della CI dell'ultima settimana, rifatti venti volte sotto
# carico: quelli che cadono di nuovo vanno negli allarmi, con i registri. La
# tendenza la legge la telemetria (telemetria.sh raccogli), dai numeri di
# ogni notte. Le PR non aspettano niente di tutto questo: è un controllo in
# più su main, mentre nessuno lavora.
#
#   notte.sh --installa      (da qui) copia lo script, il simulatore e il suo
#                            confronto sul cluster e accende il timer utente
#   notte.sh --sincronizza   (da qui, il custode ogni ora) ricopia il
#                            simulatore e il confronto se sono cambiati, e
#                            la lista dei rossi a caso da rifare
#   notte.sh --ora           (da qui) una notte adesso, anche su un main già
#                            visto (in background sul cluster)
#   notte.sh --stato         (da qui) le ultime notti e il timer
#   notte.sh --spegni        (da qui) ferma il timer
#   notte.sh                 (sul cluster, dal timer) una notte
#
# Sul cluster: lo script in ~/.local/bin/fub-notte, la configurazione e il
# simulatore in ~/.config/fub-notte/, le notti in ~/fub-cluster/notte/<commit>/
# (i registri dei banchi, i loro referti, simulatore.txt, numeri.json; le
# ultime trenta). La notte prende il lucchetto della corsia pesante di cl.sh
# e, per i tempi, quello delle misure: non si sovrappone a una prova degli
# agenti né all'aggiornamento dell'app. FUB_NOTTE=0 (nella configurazione di
# qui) la spegne all'installazione; FUB_NOTTE_ORA l'orario (02:30).
set -u

if [ "${1:-}" = "--installa" ] || [ "${1:-}" = "--sincronizza" ] || [ "${1:-}" = "--ora" ] ||
   [ "${1:-}" = "--stato" ] || [ "${1:-}" = "--spegni" ]; then
  . "$(dirname "$(readlink -f "$0")")/comune.sh"; serve_cluster
  # Il simulatore e il confronto sono del manutentore, fuori dal repository
  # (simulatore.sh): senza, la notte fa solo i banchi.
  sim_file() {
    [ -n "${FUB_SIM:-}" ] && [ -f "$FUB_SIM" ] && echo "$FUB_SIM sim.html"
    [ -n "${FUB_SIM_CMP:-}" ] && [ -f "$FUB_SIM_CMP" ] && echo "$FUB_SIM_CMP cmp.mjs"
    [ -n "${FUB_SIM_AREE:-}" ] && [ -f "$FUB_SIM_AREE" ] && echo "$FUB_SIM_AREE aree.json"
  }
  sincronizza() { # [forza]: ricopia i file del simulatore se cambiati
    local firma; firma=$(sim_file | while read -r f _; do md5sum "$f"; done | md5sum | cut -c1-32)
    [ -z "${1:-}" ] && [ "$firma" = "$(command cat "$FUB_STATO/notte-sim" 2>/dev/null)" ] && return 0
    sul_cluster 'mkdir -p ~/.config/fub-notte && rm -f ~/.config/fub-notte/sim.html ~/.config/fub-notte/cmp.mjs ~/.config/fub-notte/aree.json' || return 1
    while read -r f nome; do
      al_cluster "$f" ".config/fub-notte/.$nome.nuovo" &&
        sul_cluster "mv -f ~/.config/fub-notte/.$nome.nuovo ~/.config/fub-notte/$nome" || return 1
    done < <(sim_file)
    echo "$firma" > "$FUB_STATO/notte-sim"
    echo "simulatore copiato sul cluster$(cluster_qui && echo ' (local mode: qui)') ($(sim_file | wc -l) file)"
  }
  rossi_a_caso() { # i rossi a caso da rifare la notte dopo, se la lista è cambiata
    local lista firma
    lista=$("$FUB_DIR/telemetria.sh" da-riprodurre) || return 1
    firma=$(printf '%s' "$lista" | md5sum | cut -c1-32)
    [ "$firma" = "$(command cat "$FUB_STATO/notte-rossi" 2>/dev/null)" ] && return 0
    printf '%s\n' "$lista" | sul_cluster 'mkdir -p ~/.config/fub-notte && cat > ~/.config/fub-notte/.da-riprodurre.nuovo && mv -f ~/.config/fub-notte/.da-riprodurre.nuovo ~/.config/fub-notte/da-riprodurre' || return 1
    echo "$firma" > "$FUB_STATO/notte-rossi"
    echo "rossi a caso da rifare: $(printf '%s' "$lista" | grep -c .)"
    # La stessa lista anche sul runner di GitHub, dove i rossi nascono: sul
    # cluster spesso non ricadono (`rossi-a-caso.yml`, esito nel riassunto
    # della corsa). Un errore qui non ferma la copia sul cluster.
    if printf '%s' "$lista" | grep -q .; then
      (cd "$FUB_REPO" && gh workflow run rossi-a-caso.yml --ref main -f prove="$lista" -f giri=20) > /dev/null 2>&1 &&
        echo "rossi a caso lanciati anche sul runner di GitHub" ||
        echo "rossi a caso: il workflow sul runner di GitHub non è partito"
    fi
  }
  case "$1" in
    --installa)
      [ "${FUB_NOTTE:-1}" = 0 ] && { echo "notte spenta (FUB_NOTTE=0)"; exit 0; }
      conf=$(mktemp); trap 'rm -f "$conf"' EXIT
      {
        printf 'FUB_CLONE=%q\n' "${FUB_CLUSTER_CLONE:-~/fub-cluster/Fub-release}"
        printf 'FUB_NOTTE_ORA=%q\n' "${FUB_NOTTE_ORA:-02:30}"
        printf 'FUB_NOTTE_GIRI=%q\n' "${FUB_NOTTE_GIRI:-120}"
        # L'ambiente di cargo del cluster, come per aggiorna-pc.sh.
        printf 'FUB_ENV=%q\n' "${FUB_CLUSTER_PRELUDIO:+$FUB_CLUSTER_PRELUDIO; }${FUB_CLUSTER_ENV:-}"
        # Nel local mode, i tetti della corsia pesante anche per il servizio.
        cluster_qui && printf 'FUB_LIMITI=%q\n' "${FUB_LIMITI_PESANTE:-}"
      } > "$conf"
      sul_cluster 'mkdir -p ~/.local/bin ~/.config/fub-notte' || exit 1
      al_cluster "$(readlink -f "$0")" .local/bin/.fub-notte.nuovo || exit 1
      al_cluster "$conf" .config/fub-notte/.conf.nuovo || exit 1
      sincronizza forza || exit 1
      rm -f "$FUB_STATO/notte-rossi"; rossi_a_caso || exit 1
      sul_cluster 'chmod +x ~/.local/bin/.fub-notte.nuovo && mv -f ~/.local/bin/.fub-notte.nuovo ~/.local/bin/fub-notte && mv -f ~/.config/fub-notte/.conf.nuovo ~/.config/fub-notte/conf && ~/.local/bin/fub-notte --accendi'
      exit $? ;;
    --sincronizza) sincronizza; s=$?; rossi_a_caso || s=1; exit $s ;;
    --ora) sul_cluster 'rm -f ~/fub-cluster/notte/ultima; systemctl --user start --no-block fub-notte.service && echo "notte partita sul cluster: gli allarmi arrivano nella casella, il riassunto in fub notte --stato"'; exit $? ;;
    --stato) sul_cluster '~/.local/bin/fub-notte --mostra'; exit $? ;;
    --spegni) sul_cluster 'systemctl --user disable --now fub-notte.timer && echo "timer spento"'; exit $? ;;
  esac
fi

# Da qui in giù gira sul cluster.
CONF=$HOME/.config/fub-notte/conf
[ -f "$CONF" ] && . "$CONF"
casa() { # `~` o `$HOME` in testa diventano la casa, senza eval (aggiorna-pc.sh)
  case $1 in
    "~" | '$HOME') printf '%s' "$HOME" ;;
    "~/"*) printf '%s' "$HOME/${1#\~/}" ;;
    '$HOME/'*) printf '%s' "$HOME/${1#\$HOME/}" ;;
    *) printf '%s' "$1" ;;
  esac
}
FUB_CLONE=$(casa "${FUB_CLONE:-~/fub-cluster/Fub-release}")
# Come in aggiorna-pc.sh, l'ambiente si legge senza `set -u`.
eval "${FUB_ENV:-}"
SIMD=$HOME/.config/fub-notte
N=$HOME/fub-cluster/notte
OPT=$HOME/.local/opt/fub
REG=$N/notte.log
UNITA=$HOME/.config/systemd/user
mkdir -p "$N" "$OPT"

case "${1:-}" in
  --accendi)
    mkdir -p "$UNITA"
    command cat > "$UNITA/fub-notte.service" <<EOF
[Unit]
Description=Fub: i banchi dei tempi e il confronto col simulatore su main, una volta per notte

[Service]
Type=oneshot
Nice=10
# Il lucchetto della corsia pesante fino a 4 h, poi i banchi, il giro lungo,
# il confronto e i rossi a caso.
TimeoutStartSec=11h
$(for x in ${FUB_LIMITI:-}; do echo "$x"; done)
ExecStart=/bin/bash -lc '%h/.local/bin/fub-notte'
EOF
    command cat > "$UNITA/fub-notte.timer" <<EOF
[Unit]
Description=Fub: la notte su main alle ${FUB_NOTTE_ORA:-02:30}

[Timer]
OnCalendar=*-*-* ${FUB_NOTTE_ORA:-02:30}:00
# Un PC spento o sospeso a quell'ora la fa alla prima accensione.
Persistent=true

[Install]
WantedBy=timers.target
EOF
    systemctl --user daemon-reload && systemctl --user enable --now fub-notte.timer >/dev/null 2>&1 \
      && echo "timer acceso: ogni notte alle ${FUB_NOTTE_ORA:-02:30}" || { echo "timer non acceso"; exit 1; }
    exit 0 ;;
  --mostra)
    systemctl --user list-timers fub-notte.timer --no-pager 2>/dev/null | sed -n 2p
    echo "simulatore: $( [ -f "$SIMD/sim.html" ] && [ -f "$SIMD/cmp.mjs" ] && echo copiato || echo assente)"
    [ -f "$REG" ] && tail -n 8 "$REG"
    exit 0 ;;
  "") ;;
  *) echo "uso: notte.sh [--installa|--sincronizza|--ora|--stato|--spegni|--accendi|--mostra]" >&2; exit 2 ;;
esac

log() { echo "$(date '+%m-%d %H:%M') $*" >> "$REG"; }
origine=$(git -C "$FUB_CLONE" remote get-url origin) || { log "clone $FUB_CLONE non trovato"; exit 1; }
testa=$(timeout 120 git ls-remote "$origine" refs/heads/main | cut -f1)
[ -n "$testa" ] || { log "main non raggiungibile"; exit 1; }
[ "$testa" = "$(command cat "$N/ultima" 2>/dev/null)" ] && { log "main ${testa:0:9} già visto"; exit 0; }

# La corsia pesante, come cl.sh e aggiorna-pc.sh: un lavoro alla volta.
exec 9> /tmp/fub-strumenti-cluster.lock
flock -w 14400 9 || { log "corsia pesante occupata da quattro ore: riprovo la notte dopo"; exit 0; }
cd "$FUB_CLONE" && git fetch -q --depth 1 origin "$testa" && git checkout -qf --detach FETCH_HEAD ||
  { log "main ${testa:0:9}: checkout non riuscito"; exit 1; }
titolo=$(git log -1 --format=%s | cut -c1-60)
D=$N/${testa:0:12}; rm -rf "$D"; mkdir -p "$D/banchi"
cd apps/client || exit 1
log "main ${testa:0:9} ($titolo): comincio"

# I tempi, col lucchetto delle misure: la corsia leggera aspetta.
exec 8> /tmp/fub-strumenti-misura.lock
flock -x 8
touch "$D/inizio"
: > "$D/esiti"
# Una porta sua: su quella di default un banco aperto a mano alla stessa ora
# fermava tutti quelli della notte («Port 1431 is already in use»).
export FUB_BENCH_PORT=1448
banco() { # <nome> <secondi> <comando...>: un banco, il suo registro e l'esito
  # (codice d'uscita, secondi, referti scritti: con un referto il banco è
  # arrivato in fondo, e un codice diverso da zero è il suo giudizio rosso)
  local nome=$1 limite=$2 t0 rc; shift 2
  t0=$(date +%s); touch "$D/.t-$nome"
  timeout "$limite" "$@" > "$D/banchi/$nome.log" 2>&1; rc=$?
  printf '%s %s %s %s\n' "$nome" "$rc" "$(( $(date +%s) - t0 ))" \
    "$(find bench/.output -name '*.json' -newer "$D/.t-$nome" 2>/dev/null | wc -l)" >> "$D/esiti"
  rm -f "$D/.t-$nome"
}
banco large 3600 node bench/large.mjs
banco albero 1800 node bench/tree.mjs
banco griglia 2400 node bench/grid-gestures.mjs
banco interazione 2400 node bench/interaction.mjs
banco grafo 2400 node bench/graph-scale.mjs --nodes 2000 --seed 6 --cycles 3
# I referti scritti da questi banchi (bench/.output, sottocartelle comprese).
find bench/.output -name '*.json' -newer "$D/inizio" 2>/dev/null | while read -r f; do
  r=${f#bench/.output/}; mkdir -p "$D/banchi/$(dirname "$r")"; cp "$f" "$D/banchi/$r"
done

# Il giro lungo nell'app vera: la memoria del banco WebView (R1) con
# FUB_NOTTE_GIRI giri di «apri un file per modalità, chiudi tutto», circa
# un'ora a centoventi, invece dei quindici delle PR. Dopo ogni giro la memoria
# dei processi, con la raccolta forzata della WebView davanti (serve l'app con
# `bench-gc`, costruita qui accanto a quella di aggiorna-pc.sh: cambia solo
# fub-app), e gli elementi della pagina; la pendenza su tanti giri vede le
# perdite piccole che quindici giri confondono col rumore.
GIRI=${FUB_NOTTE_GIRI:-120}
if [ "$GIRI" -gt 0 ] 2>/dev/null; then
  X=(env -u WAYLAND_DISPLAY GDK_BACKEND=x11 xvfb-run -a -s "-screen 0 1280x800x24 -maxclients 2048 -noreset")
  bin=${CARGO_TARGET_DIR:-$FUB_CLONE/target}/release/fub
  t0=$(date +%s)
  if timeout 1800 npm run build > "$D/banchi/giro-lungo-build.log" 2>&1 &&
     (cd "$FUB_CLONE" && timeout 5400 cargo build --release --locked -p fub-app --features tauri/custom-protocol,bench-gc) \
       >> "$D/banchi/giro-lungo-build.log" 2>&1 &&
     install -m 755 "$bin" "$D/fub-gc"; then
    printf 'giro-lungo-build 0 %s 1\n' "$(( $(date +%s) - t0 ))" >> "$D/esiti"
    t0=$(date +%s)
    timeout 9000 "${X[@]}" node bench/webview/run.mjs --app="$D/fub-gc" --only=R1 --rounds="$GIRI" \
      --out="$D/giro-lungo" --native-driver=/usr/bin/WebKitWebDriver > "$D/banchi/giro-lungo.log" 2>&1; rc=$?
    printf 'giro-lungo %s %s %s\n' "$rc" "$(( $(date +%s) - t0 ))" "$([ -f "$D/giro-lungo/R1.json" ] && echo 1 || echo 0)" >> "$D/esiti"
    rm -f "$D/fub-gc"
  else
    printf 'giro-lungo-build 1 %s 0\n' "$(( $(date +%s) - t0 ))" >> "$D/esiti"
  fi
fi

flock -u 8

# Il confronto col simulatore, come simulatore.sh ma su un commit solo: le
# righe di differenza di ogni area, ordinate, da confrontare con la notte prima.
# Non misura tempi: la corsia leggera può riprendere.
if [ -f "$SIMD/sim.html" ] && [ -f "$SIMD/cmp.mjs" ]; then
  PORTA=1449
  export SIM=$SIMD/sim.html APP=http://127.0.0.1:$PORTA PWDIR=$PWD
  [ -f "$SIMD/aree.json" ] && export AREE=$SIMD/aree.json
  setsid npx vite --config vite.bench.config.ts --host 127.0.0.1 --port $PORTA --strictPort --clearScreen false > "$D/vite.log" 2>&1 &
  v=$!
  for _ in $(seq 1 120); do curl -sf -o /dev/null "$APP/" && break; sleep 2; done
  if curl -sf -o /dev/null "$APP/"; then
    : > "$D/simulatore.grezzo"
    for area in $(node "$SIMD/cmp.mjs" --list); do
      for luce in light dark; do
        timeout 300 node "$SIMD/cmp.mjs" --diff "$area" --light "$luce" 2>&1 | grep -v '^== ' | sed "s|^|$area/$luce: |" >> "$D/simulatore.grezzo"
      done
    done
    sort -u "$D/simulatore.grezzo" > "$D/simulatore.txt" && rm -f "$D/simulatore.grezzo"
    echo "simulatore 0 0 1" >> "$D/esiti"
  else
    echo "simulatore 1 0 0" >> "$D/esiti"
  fi
  kill -- -$v 2>/dev/null; wait $v 2>/dev/null
fi

# I rossi a caso della CI, rifatti sotto carico sul main della notte: quattro
# core come il runner di GitHub, e su quegli stessi core quattro cicli a vuoto
# che li rallentano. La lista la fa la telemetria di qui (telemetria.sh
# da-riprodurre), il custode la ricopia ogni ora. Un giro è rosso quando il
# lettore dei registri della CI (telemetria.py prove-rosse) trova nel suo
# registro la stessa prova: stesso nome, stesso giudizio. Le misure dei tempi
# sono finite: il lucchetto delle misure tiene ferma la corsia leggera, che il
# carico falserebbe. Se quella ha un lavoro lungo si salta dopo dieci minuti:
# aspettarlo terrebbe ferma anche la pesante, con l'app di main in coda.
LISTA=$SIMD/da-riprodurre
LETTORE=$FUB_CLONE/.claude/strumenti/telemetria.py
RIPETI=$FUB_CLONE/.github/scripts/ripeti-rossi.sh
# Un main senza il lettore (prima di prove-rosse) o senza il ripetitore salta
# il passo.
if grep -q . "$LISTA" 2>/dev/null && [ -x "$RIPETI" ] &&
   python3 -I "$LETTORE" prove-rosse < /dev/null > /dev/null 2>&1 &&
   { flock -w 600 -x 8 || { log "main ${testa:0:9}: corsia leggera occupata, i rossi a caso alla prossima notte"; false; }; }; then
  carico=()
  for c in 0 1 2 3; do taskset -c "$c" bash -c 'while :; do :; done' & carico+=($!); done
  LETTORE=$LETTORE PREFISSO="taskset -c 0-3" FINE=$(( $(date +%s) + 7200 )) "$RIPETI" "$LISTA" "$D" 20
  kill "${carico[@]}" 2>/dev/null; wait "${carico[@]}" 2>/dev/null
  flock -u 8
fi

# I numeri della notte, il confronto con le notti prima e gli allarmi.
python3 -I - "$N" "$D" "$testa" "$titolo" <<'PY' >> "$OPT/allarmi"
import glob, json, os, platform, re, statistics, subprocess, sys, time

N, D, testa, titolo = sys.argv[1:5]
corto = testa[:9]
# Più lento: oltre una volta e tre decimi della mediana delle notti prima e
# oltre 5 ms; serve la stessa cosa anche la notte prima (il rumore di una
# notte sola resta nel registro). Servono almeno tre notti di storia.
VOLTE, MARGINE, STORIA, MINIMO = 1.3, 5.0, 5, 3
# Il giro lungo: una perdita è memoria che cresce di più di 2 MiB per giro
# (240 MiB in un'ora), o la pagina che tiene almeno un elemento in più a ogni
# giro con le schede chiuse.
PERDITA_MIB, PERDITA_ELEMENTI = 2.0, 1.0


def numero(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def macchina():
    """Il PC della notte, per modello: processore, core, memoria e scheda
    video. Mai il suo nome. I tempi e la memoria di due PC non si confrontano."""
    def leggi(f):
        try:
            with open(f) as fh:
                return fh.read()
        except OSError:
            return ""
    cpu = re.search(r"^model name\s*:\s*(.+)$", leggi("/proc/cpuinfo"), re.M)
    ram = re.search(r"^MemTotal:\s*(\d+)", leggi("/proc/meminfo"), re.M)
    try:
        pci = subprocess.run(["lspci"], capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        pci = ""
    schede = sorted(re.findall(r"(?:VGA compatible|3D|Display) controller: (.+)$", pci, re.M))
    return {"processore": cpu.group(1).strip() if cpu else platform.machine(), "core": os.cpu_count(),
            "memoria_gib": round(int(ram.group(1)) / 2**20) if ram else None,
            "scheda": "; ".join(schede) or None}


def piatto(nome, r):
    """I numeri di un referto, con un nome stabile per notte: per i disegni
    grandi quelli che il banco giudica (il passo peggiore di ogni corsa, i
    compiti lunghi fuori dai passi, l'apertura); per gli altri banchi le foglie
    numeriche che sono tempi o quantili, senza i campioni, i limiti e
    l'ambiente."""
    out = {}
    if os.path.basename(nome).startswith("large"):
        for misura, d in (r.get("drawings") or {}).items():
            p = f"{nome}/{misura}"
            for k in ("openMs", "quietMs"):
                if numero((d.get("open") or {}).get(k)):
                    out[f"{p}/apertura.{k}"] = d["open"][k]
            for corsa, g in (d.get("runs") or {}).items():
                if not isinstance(g, dict):
                    continue
                if "runs" in g:
                    m = [s["medianMs"] for s in g.get("steps", []) if numero(s.get("medianMs"))]
                    if m:
                        out[f"{p}/{corsa}.passo_peggiore"] = max(m)
                    # Le corse di conferma di un rosso contano nella stessa mediana.
                    w = [x for x in (g.get("worstLongTaskMs") or []) + (g.get("confirmLongTaskMs") or []) if numero(x)]
                    if w:
                        out[f"{p}/{corsa}.fuori_dai_passi"] = statistics.median(w)
                    w = [x for x in g.get("worstPauseMs") or [] if numero(x)]
                    if w:
                        out[f"{p}/{corsa}.pausa_del_browser"] = statistics.median(w)
                    continue
                for k, q in (("moveMs", "p50"), ("responseMs", "max"), ("redrawMs", "max"), ("writeMs", "max"), ("settleMs", "max")):
                    v = g.get(k) or {}
                    if v.get("count") and numero(v.get(q)):
                        out[f"{p}/{corsa}.{k}.{q}"] = v[q]
        return out

    if os.path.basename(nome) == "interazione":
        # Una voce per prova: la battuta e il cursore (mediana e novantesimo),
        # i tempi della palette, dell'apertura e dell'impaginazione.
        for x in r.get("report") or []:
            p = f"{nome}/{x.get('id')}"
            for parte, nomi in (("type", "battuta"), ("move", "cursore")):
                for q in ("median", "p90"):
                    if numero((x.get(parte) or {}).get(q)):
                        out[f"{p}/{nomi}.{q}"] = x[parte][q]
            for k in ("first", "settled", "visible", "longest", "render", "final", "underEyes"):
                if numero(x.get(k)):
                    out[f"{p}/{k}"] = x[k]
        return out

    # Fuori: la configurazione, i campioni, le soglie, la durata del banco e
    # la sua prova di sé (il compito lungo che pianta per vedere se lo vede).
    via = re.compile(r"config|environment|sample|limit|budget|threshold|soglia|^total|selfTest", re.I)
    tempo = re.compile(r"(Ms|_ms|p50|p75|p90|p95|p99|median|mediana)$")

    def giu(x, path):
        if isinstance(x, dict):
            for k, v in x.items():
                if not via.search(k):
                    giu(v, f"{path}/{k}" if path else k)
        elif numero(x) and tempo.search(path.rsplit("/", 1)[-1]):
            out[f"{nome}/{path}"] = x
    giu(r, "")
    return out


numeri = {}
errori = []
for f in sorted(glob.glob(os.path.join(D, "banchi", "**", "*.json"), recursive=True)):
    nome = os.path.relpath(f, os.path.join(D, "banchi"))[:-5]
    try:
        with open(f) as fh:
            numeri.update(piatto(nome, json.load(fh)))
    except (OSError, ValueError) as e:
        errori.append(f"{nome}: {e}")

esiti = {}
with open(os.path.join(D, "esiti")) as fh:
    for riga in fh:
        c = riga.split()
        esiti[c[0]] = {"rc": int(c[1]), "s": int(c[2]), "referti": int(c[3]) if len(c) > 3 else None}

prima = []
for p in glob.glob(os.path.join(N, "*", "numeri.json")):
    if os.path.dirname(p) == D:
        continue
    try:
        with open(p) as fh:
            prima.append(json.load(fh))
    except (OSError, ValueError):
        pass
# Solo le notti dello stesso PC. Quelle senza `macchina` sono di prima che il
# referto la dicesse: stanno in questa cartella, che è di questo PC.
pc = macchina()
prima = [h for h in prima if h.get("macchina", pc) == pc]
prima.sort(key=lambda x: x.get("t", 0))
storia = prima[-STORIA:]
ultima = prima[-1] if prima else {}

peggiori, migliori = {}, {}
for k, v in numeri.items():
    xs = [h["numeri"][k] for h in storia if k in h.get("numeri", {})]
    if len(xs) < MINIMO:
        continue
    base = statistics.median(xs)
    if v > base * VOLTE and v - base > MARGINE:
        peggiori[k] = [round(base, 1), round(v, 1)]
    elif v * VOLTE < base and base - v > MARGINE:
        migliori[k] = [round(base, 1), round(v, 1)]
conferme = sorted(k for k in peggiori if k in ultima.get("peggiori", {}))

sim = None
st = os.path.join(D, "simulatore.txt")
if os.path.exists(st):
    with open(st) as fh:
        ora = set(fh.read().splitlines())
    sim = {"righe": len(ora)}
    prec = next((os.path.join(N, h["commit"][:12], "simulatore.txt") for h in reversed(prima)
                 if os.path.exists(os.path.join(N, h["commit"][:12], "simulatore.txt"))), None)
    if prec:
        with open(prec) as fh:
            vecchie = set(fh.read().splitlines())
        nuove = sorted(ora - vecchie)
        sim.update(nuove=len(nuove), tolte=len(vecchie - ora), esempi=nuove[:5])

# I rossi a caso rifatti: prova, giri, rossi, altri rossi, secondi, esito.
instabili = []
it = os.path.join(D, "instabili.tsv")
if os.path.exists(it):
    with open(it) as fh:
        for riga in fh:
            c = riga.rstrip("\n").split("\t")
            if len(c) == 6:
                instabili.append({"prova": c[0], "giri": int(c[1]), "rossi": int(c[2]), "altri": int(c[3]),
                                  "s": int(c[4]), "esito": c[5]})

# Il giro lungo nell'app vera: i numeri che dicono se qualcosa resta.
giro = None
gl = os.path.join(D, "giro-lungo", "R1.json")
if os.path.exists(gl):
    try:
        with open(gl) as fh:
            r1 = json.load(fh)
        giro = {k[3:]: x for k, x in (r1.get("values") or {}).items() if numero(x) and (
            k.startswith("R1.giri.") or k.startswith("R1.residuo") or k in ("R1.vuota.MiB", "R1.aperte.MiB"))}
        giro["giri"] = len(r1.get("rounds") or [])
    except (OSError, ValueError) as e:
        errori.append(f"giro lungo: {e}")

rec = {"commit": testa, "titolo": titolo, "t": int(time.time()), "macchina": pc, "numeri": numeri, "esiti": esiti,
       "peggiori": peggiori, "migliori": migliori, "conferme": conferme, "sim": sim, "errori": errori,
       "storia": len(storia), "instabili": instabili, "giro_lungo": giro}
with open(os.path.join(D, "numeri.json.nuovo"), "w") as fh:
    json.dump(rec, fh, ensure_ascii=False)
os.replace(os.path.join(D, "numeri.json.nuovo"), os.path.join(D, "numeri.json"))

testa_riga = f"notte su main {corto} ({titolo})"
for nome, e in esiti.items():
    if e["rc"] == 0:
        continue
    if e["rc"] == 124 or e.get("referti") == 0:
        perche = "fermato dal tempo limite" if e["rc"] == 124 else f"uscito con {e['rc']} senza referto"
        try:
            with open(f"{D}/banchi/{nome}.log", encoding="utf-8", errors="replace") as fh:
                if "is already in use" in fh.read():
                    perche = "porta occupata da un altro banco: non è un difetto di main"
        except OSError:
            pass
        print(f"{testa_riga}: il banco {nome} non è arrivato in fondo ({perche}; registro in {D}/banchi/{nome}.log)")
    elif (ultima.get("esiti") or {}).get(nome, {}).get("rc") == 0:
        # Il giudizio del banco, rosso: avvisa solo quando cambia. Un banco
        # rosso ogni notte (soglie della CI sul cluster) resta nel registro.
        print(f"{testa_riga}: il banco {nome} è rosso stanotte e la notte prima era verde "
              f"(righe rosse in fondo a {D}/banchi/{nome}.log)")
if conferme:
    print(f"{testa_riga}: più lento due notti di fila ({len(conferme)} misure): "
          + "; ".join(f"{k} {peggiori[k][1]:g} ms (mediana delle notti prima {peggiori[k][0]:g})" for k in conferme[:4])
          + (f" (tutte in {D}/numeri.json)" if len(conferme) > 4 else ""))
if sim and sim.get("nuove"):
    print(f"{testa_riga}: differenze nuove dal simulatore rispetto alla notte prima: {sim['nuove']} "
          f"({sim['tolte']} tolte; elenco in {D}/simulatore.txt): " + " | ".join(x[:90] for x in sim["esempi"][:3]))
if giro:
    prima_giro = ultima.get("giro_lungo") or {}
    cresce = lambda g: (g.get("giri.pendenza.MiB") or 0) > PERDITA_MIB
    lascia = lambda g: (g.get("giri.elementi.pendenza") or 0) >= PERDITA_ELEMENTI
    gruppi = sorted(((k.split(".")[1], x) for k, x in giro.items()
                     if k.startswith("giri.") and k.endswith(".pendenza.MiB") and k.count(".") == 3),
                    key=lambda t: -t[1])
    if cresce(giro) and not cresce(prima_giro):
        print(f"{testa_riga}: nel giro lungo dell'app vera ({giro['giri']} giri) la memoria cresce di "
              f"{giro['giri.pendenza.MiB']:.1f} MiB per giro ({giro.get('giri.primo.MiB', 0):.0f} → "
              f"{giro.get('giri.ultimo.MiB', 0):.0f} MiB dopo la chiusura; per processo: "
              + ", ".join(f"{g} {x:+.1f}" for g, x in gruppi[:3]) + f"; referto in {D}/giro-lungo/R1.json)")
    if lascia(giro) and not lascia(prima_giro):
        print(f"{testa_riga}: nel giro lungo dell'app vera le schede chiuse lasciano "
              f"{giro['giri.elementi.pendenza']:.1f} elementi della pagina per giro "
              f"({giro.get('giri.elementi.primo', 0):.0f} → {giro.get('giri.elementi.ultimo', 0):.0f}; referto in {D}/giro-lungo/R1.json)")
for i in instabili:
    if i["esito"] == "riprodotto":
        print(f"{testa_riga}: rosso a caso riprodotto sotto carico: {i['prova']}, rosso {i['rossi']} volte su "
              f"{i['giri']} (registri dei giri rossi in {D}/instabili/)")
    elif i["esito"] == "sempre rosso":
        print(f"{testa_riga}: {i['prova']} rosso tutte le {i['giri']} volte sotto carico: un difetto di main o "
              f"del cluster, non un caso (registri in {D}/instabili/)")
if errori:
    print(f"{testa_riga}: referti non letti: " + "; ".join(errori[:3]))

with open(os.path.join(N, "notte.log"), "a") as fh:
    fh.write(time.strftime("%m-%d %H:%M ") + f"main {corto}: {len(numeri)} numeri, storia {len(storia)} notti; "
             f"più lenti {len(peggiori)} (confermati {len(conferme)}), più veloci {len(migliori)}; "
             + (f"simulatore {sim['righe']} righe, {sim.get('nuove', '—')} nuove, {sim.get('tolte', '—')} tolte; " if sim else "simulatore assente; ")
             + "banchi " + ", ".join(f"{n} {e['rc']} in {e['s']} s" for n, e in esiti.items())
             + "".join(f"; {i['prova']} {i['rossi']}/{i['giri']} {i['esito']}" for i in instabili)
             + (f"; giro lungo {giro['giri']} giri, memoria {giro.get('giri.pendenza.MiB', 0):+.1f} MiB e "
                f"elementi {giro.get('giri.elementi.pendenza', 0):+.1f} per giro" if giro else "") + "\n")
PY

echo "$testa" > "$N/ultima"
# Le ultime trenta notti bastano per la tendenza.
ls -dt "$N"/[0-9a-f]*/ 2>/dev/null | tail -n +31 | xargs -r rm -rf
