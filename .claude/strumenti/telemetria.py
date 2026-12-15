#!/usr/bin/env python3
"""telemetria.py: il cuore di telemetria.sh (lì l'uso). Solo la libreria
standard; ogni errore di una fonte (GitHub, cluster, registri) salta quella
fonte e lascia le altre."""
import json
import os
import re
import statistics
import subprocess
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime

STATO = os.environ["FUB_STATO"]
LOG = os.environ["FUB_LOG"]
REPO = os.environ["FUB_REPO"]
CLUSTER = os.environ.get("FUB_CLUSTER", "")
T = os.path.join(STATO, "telemetria")
os.makedirs(T, exist_ok=True)
ORA = time.time()
FOTO_ROBOT = "test(banco): baseline dal runner"


# --- archivio ---------------------------------------------------------------

def aggiungi(tipo, rec):
    with open(os.path.join(T, f"{tipo}.jsonl"), "a") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def leggi(tipo, da=0.0):
    p = os.path.join(T, f"{tipo}.jsonl")
    if not os.path.exists(p):
        return []
    out = []
    with open(p) as f:
        for riga in f:
            try:
                r = json.loads(riga)
            except ValueError:
                continue
            if r.get("t", 0) >= da:
                out.append(r)
    return out


def carica(nome, vuoto):
    try:
        with open(os.path.join(T, nome)) as f:
            return json.load(f)
    except (OSError, ValueError):
        return vuoto


def salva(nome, dati):
    p = os.path.join(T, nome)
    with open(p + ".nuovo", "w") as f:
        json.dump(dati, f, ensure_ascii=False)
    os.replace(p + ".nuovo", p)


def iso(s):
    """Un orario ISO di GitHub o di Claude Code in secondi."""
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def gh(args, timeout=180):
    """Le righe JSON di `gh api ... --jq`, dalla cartella del repo."""
    r = subprocess.run(["gh"] + args, cwd=REPO, capture_output=True, text=True, timeout=timeout)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip()[:200])
    return [json.loads(x) for x in r.stdout.splitlines() if x.strip()]


def mediana(xs):
    xs = [x for x in xs if x is not None]
    return statistics.median(xs) if xs else None


def quantile(xs, q):
    xs = sorted(x for x in xs if x is not None)
    return xs[min(len(xs) - 1, int(q * len(xs)))] if xs else None


def minuti(s):
    return "—" if s is None else f"{s / 60:.0f} min" if s >= 60 else f"{s:.0f} s"


def ore(s):
    return f"{s / 3600:.1f} h"


# --- registra -----------------------------------------------------------------

def registra(tipo, coppie):
    rec = {"t": round(ORA)}
    for c in coppie:
        k, _, v = c.partition("=")
        try:
            rec[k] = int(v)
        except ValueError:
            try:
                rec[k] = float(v)
            except ValueError:
                rec[k] = v
    aggiungi(tipo, rec)


# --- raccogli -------------------------------------------------------------------

def raccogli_ci(cur, limite_job=150):
    """Le corse finite di ogni flusso di GitHub Actions, coi tempi dei job."""
    visti = set(carica("ci-visti.json", []))
    dal = datetime.fromtimestamp(cur.get("raccolta", ORA - 3 * 86400) - 86400).strftime("%Y-%m-%d")
    corse = gh(["api", "--paginate", f"repos/{{owner}}/{{repo}}/actions/runs?per_page=100&created=%3E%3D{dal}",
                "--jq", ".workflow_runs[] | {id, name, head_branch, event, status, conclusion, run_attempt,"
                " created_at, run_started_at, updated_at, head_sha}"])
    nuovi = 0
    for c in sorted(corse, key=lambda c: c["id"]):
        k = f'{c["id"]}-{c["run_attempt"]}'
        if c["status"] != "completed" or k in visti:
            continue
        creata, iniziata, finita = iso(c["created_at"]), iso(c["run_started_at"]), iso(c["updated_at"])
        rec = {"t": round(finita or ORA), "id": c["id"], "flusso": c["name"], "ramo": c["head_branch"],
               "evento": c["event"], "esito": c["conclusion"], "tentativo": c["run_attempt"],
               "sha": (c["head_sha"] or "")[:9],
               "coda": round(iniziata - creata) if iniziata and creata and c["run_attempt"] == 1 else None,
               "durata": round(finita - iniziata) if finita and iniziata else None, "job": None}
        if c["conclusion"] not in ("cancelled", "skipped") and limite_job > 0:
            limite_job -= 1
            try:
                job = gh(["api", "--paginate",
                          f'repos/{{owner}}/{{repo}}/actions/runs/{c["id"]}/attempts/{c["run_attempt"]}/jobs?per_page=100',
                          "--jq", ".jobs[] | {i: .id, n: .name, e: .conclusion, a: .started_at, f: .completed_at}"])
                rec["job"] = [{"i": j["i"], "n": j["n"], "e": j["e"],
                               "s": round(iso(j["f"]) - iso(j["a"])) if iso(j["f"]) and iso(j["a"]) else None}
                              for j in job]
            except Exception:
                pass
        aggiungi("ci", rec)
        visti.add(k)
        nuovi += 1
    salva("ci-visti.json", sorted(visti)[-20000:])
    return f"ci: {nuovi} corse nuove"


def raccogli_pr(cur):
    visti = set(carica("pr-visti.json", []))
    dal = datetime.fromtimestamp(cur.get("raccolta", ORA - 3 * 86400) - 86400).strftime("%Y-%m-%d")
    # GraphQL a mano: `gh pr list --json commits` chiede anche gli autori di
    # ogni commit e GitHub lo rifiuta oltre poche PR.
    prs = gh(["api", "graphql", "-F", f"q=repo:{{owner}}/{{repo}} is:pr is:closed author:@me closed:>={dal}",
              "-f", "query=query($q:String!){search(query:$q,type:ISSUE,first:100){nodes{... on PullRequest{"
              "number headRefName title createdAt closedAt mergedAt commits(last:100){nodes{commit{messageHeadline}}}}}}}",
              "--jq", ".data.search.nodes[]"])
    nuovi = 0
    for p in prs:
        if p["number"] in visti:
            continue
        aperta, chiusa = iso(p["createdAt"]), iso(p["closedAt"])
        titoli = [n["commit"]["messageHeadline"] for n in (p.get("commits") or {}).get("nodes", [])]
        aggiungi("pr", {"t": round(chiusa or ORA), "n": p["number"], "ramo": p["headRefName"],
                        "titolo": p["title"][:120], "unita": bool(p.get("mergedAt")), "aperta": round(aperta or 0),
                        "ore": round((chiusa - aperta) / 3600, 2) if chiusa and aperta else None,
                        "commit": len(titoli), "commit_robot": sum(t.startswith(FOTO_ROBOT) for t in titoli)})
        visti.add(p["number"])
        nuovi += 1
    salva("pr-visti.json", sorted(visti)[-5000:])
    return f"pr: {nuovi} chiuse nuove"


def raccogli_agente(cur):
    """Chiamate e token per giorno dai registri di Claude Code del repo: quanto
    costa il contesto (la cache riletta a ogni chiamata) e quante chiamate."""
    cartella = os.path.expanduser("~/.claude/projects/" + re.sub(r"[^A-Za-z0-9]", "-", REPO))
    if not os.path.isdir(cartella):
        return "agente: nessun registro"
    posizioni = cur.setdefault("agente", {})
    giorni = carica("agente.json", {})
    visti = carica("agente-visti.json", [])
    vs = set(visti)
    nuove = 0
    for nome in sorted(os.listdir(cartella)):
        if not nome.endswith(".jsonl"):
            continue
        p = os.path.join(cartella, nome)
        da = posizioni.get(nome, 0)
        if os.path.getsize(p) < da:
            da = 0
        with open(p, "rb") as f:
            f.seek(da)
            while True:
                riga = f.readline()
                if not riga or not riga.endswith(b"\n"):
                    break
                da = f.tell()
                if b'"usage"' not in riga or b'"assistant"' not in riga:
                    continue
                try:
                    d = json.loads(riga)
                except ValueError:
                    continue
                m = d.get("message") or {}
                u = m.get("usage")
                mid = m.get("id") or d.get("uuid")
                if not isinstance(u, dict) or not mid or mid in vs:
                    continue
                vs.add(mid)
                visti.append(mid)
                t = iso(d.get("timestamp"))
                if not t:
                    continue
                g = giorni.setdefault(datetime.fromtimestamp(t).strftime("%Y-%m-%d"),
                                      {"chiamate": 0, "ingresso": 0, "cache_lettura": 0, "cache_scrittura": 0, "uscita": 0})
                g["chiamate"] += 1
                g["ingresso"] += u.get("input_tokens") or 0
                g["cache_lettura"] += u.get("cache_read_input_tokens") or 0
                g["cache_scrittura"] += u.get("cache_creation_input_tokens") or 0
                g["uscita"] += u.get("output_tokens") or 0
                nuove += 1
        posizioni[nome] = da
    salva("agente.json", giorni)
    salva("agente-visti.json", visti[-30000:])
    return f"agente: {nuove} chiamate nuove"


NODE_MAIN = r"""
const fs = require("node:fs"), C = process.env.HOME + "/fub-cluster/app-vera";
let commits = []; try { commits = fs.readFileSync(C + "/main.txt", "utf8").trim().split("\n").slice(-60); } catch {}
const KEYS = ["S1.keyToPaint.p95", "S2.noteSwitch.p95", "S6.coldStart"];
for (const c of commits) {
  const f = `${C}/${c}/scenari/referto.json`;
  try {
    const r = JSON.parse(fs.readFileSync(f, "utf8")).results ?? {};
    const v = Object.fromEntries(KEYS.map((k) => [k.split(".")[0], r[k.split(".")[0]]?.values?.[k] ?? null]));
    console.log(JSON.stringify({ commit: c, t: Math.round(fs.statSync(f).mtimeMs / 1000), ...v }));
  } catch {}
}
"""


def raccogli_prestazioni(cur):
    """I tempi di main nell'app vera (S1 digitazione, S2 cambio di nota, S6
    avvio) che aggiorna-pc.sh misura a ogni main nuovo sul cluster."""
    if not CLUSTER:
        return "main: nessun cluster"
    r = subprocess.run(["ssh", "-o", "ConnectTimeout=8", "-o", "BatchMode=yes", CLUSTER, "bash -lc 'node -'"],
                       input=NODE_MAIN, capture_output=True, text=True, timeout=90)
    visti = {x["commit"] for x in leggi("main")}
    nuovi = 0
    for riga in r.stdout.splitlines():
        try:
            x = json.loads(riga)
        except ValueError:
            continue
        if x["commit"] not in visti:
            aggiungi("main", x)
            nuovi += 1
    return f"main: {nuovi} misure nuove"


def leggi_banco(testo):
    """Il riassunto del banco visivo dal registro del job: le foto rosse, quelle
    sotto la soglia (diverse dalla baseline ma non abbastanza per cadere) e
    quelle che hanno chiesto un secondo scatto."""
    rosse = sorted(set(re.findall(r"✗ ([\w.-]+\.png): \d+ pixel diversi", testo)))
    sotto = sorted({(f, int(n)) for f, n in re.findall(r"\[notice\]([\w.-]+\.png): (\d+) pixel diversi", testo)})
    secondi = sorted(set(re.findall(r"↻ ([\w.-]+\.png): secondo scatto", testo)))
    tot = re.search(r"(\d+)/(\d+) foto uguali alle baseline", testo)
    return {"rosse": rosse, "sotto": [list(x) for x in sotto], "secondi": secondi,
            "uguali": int(tot.group(1)) if tot else None, "totale": int(tot.group(2)) if tot else None}


def leggi_a11y(testo):
    """Il riassunto di un job di contrasto e tastiera: le scene pulite e le rosse."""
    tot = re.search(r"(\d+)/(\d+) scene pulite", testo)
    rossi = sorted(set(re.findall(r"✗ ([\w.-]+ \((?:light|dark)\))", testo)))
    rossi += sorted(set(f"tab {m}" for m in re.findall(r"\[tab-order\] \[\d+\] — (Tab atteso[^(]*)", testo)))
    return {"pulite": int(tot.group(1)) if tot else None, "scene": int(tot.group(2)) if tot else None, "rossi": rossi[:8]}


def raccogli_qualita(cur, limite=12):
    """La qualità delle prove di main, corsa per corsa: dai registri del banco
    visivo e dei job di contrasto e tastiera (pochi KB ciascuno), le foto sotto
    la soglia che restano uguali di corsa in corsa (baseline indietro), quelle
    instabili e le scene rosse."""
    visti = {x["id"] for x in leggi("qualita")}
    nuovi = 0
    for c in sorted(leggi("ci", ORA - 3 * 86400), key=lambda c: -c["t"]):
        if limite <= 0:
            break
        if c["flusso"] != "CI" or c["ramo"] != "main" or c["id"] in visti or c["esito"] not in ("success", "failure"):
            continue
        job = c.get("job") or []
        if not any(j.get("i") for j in job):
            # Una corsa raccolta prima che si tenesse l'id dei job.
            limite -= 1
            try:
                job = gh(["api", f'repos/{{owner}}/{{repo}}/actions/runs/{c["id"]}/jobs?per_page=100',
                          "--jq", ".jobs[] | {i: .id, n: .name, e: .conclusion}"])
            except Exception:
                continue
        job = [j for j in job if j.get("i") and j.get("e") in ("success", "failure")]
        banco = [j for j in job if j["n"].startswith("banco visivo")]
        a11y = [j for j in job if j["n"].startswith("contrasto e tastiera")]
        if not banco and not a11y:
            continue
        rec = {"t": c["t"], "id": c["id"], "sha": c["sha"], "banco": None, "a11y": []}
        for j in banco[:1] + a11y:
            limite -= 1
            r = subprocess.run(["gh", "api", f'repos/{{owner}}/{{repo}}/actions/jobs/{j["i"]}/logs'],
                               cwd=REPO, capture_output=True, text=True, timeout=120)
            if r.returncode != 0:
                continue
            if j in banco:
                rec["banco"] = leggi_banco(r.stdout)
            else:
                rec["a11y"].append({"job": j["n"], **leggi_a11y(r.stdout)})
        aggiungi("qualita", rec)
        visti.add(c["id"])
        nuovi += 1
    return f"qualità: {nuovi} corse di main lette"


def raccogli():
    cur = carica("cursore.json", {})
    esiti = []
    for f in (raccogli_ci, raccogli_pr, raccogli_agente, raccogli_prestazioni, raccogli_qualita):
        try:
            esiti.append(f(cur))
        except Exception as e:  # una fonte giù non ferma le altre
            esiti.append(f"{f.__name__}: saltata ({str(e)[:120]})")
    cur["raccolta"] = round(ORA)
    salva("cursore.json", cur)
    return esiti


# --- eventi e casella -------------------------------------------------------------

def righe_datate(percorso, da):
    """Le righe «MM-DD HH:MM testo» di un file degli strumenti, dall'istante
    `da`; l'anno è quello che non mette la riga nel futuro."""
    out = []
    try:
        f = open(percorso, errors="replace")
    except OSError:
        return out
    oggi = datetime.fromtimestamp(ORA)
    with f:
        for riga in f:
            m = re.match(r"^(\d\d)-(\d\d) (\d\d):(\d\d) (.*)", riga)
            if not m:
                continue
            mese, giorno, h, mi, testo = int(m[1]), int(m[2]), int(m[3]), int(m[4]), m[5]
            try:
                d = datetime(oggi.year, mese, giorno, h, mi)
                if d.timestamp() > ORA + 3600:
                    d = d.replace(year=oggi.year - 1)
            except ValueError:
                continue
            if d.timestamp() >= da:
                out.append(testo)
    return out


def classe(nome):
    for p in ("prova-auto", "prova", "app-vera", "simulatore", "deb"):
        if nome.startswith(p):
            return p
    return "a mano"


# --- rapporto ----------------------------------------------------------------------

def calcola(giorni):
    da = ORA - giorni * 86400
    q = {"da": da}
    q["cluster"] = leggi("cluster", da)
    q["ci"] = leggi("ci", da)
    q["pr"] = leggi("pr", da)
    q["main"] = leggi("main", da - 6 * 86400)
    q["qualita"] = sorted(leggi("qualita", da), key=lambda x: x["t"])
    q["sveglie"] = leggi("sveglia", da)
    q["eventi"] = righe_datate(os.path.join(STATO, "eventi.log"), da)
    q["casella"] = righe_datate(os.path.join(STATO, "casella.letta"), da) + righe_datate(os.path.join(STATO, "casella"), da)
    giorni_a = carica("agente.json", {})
    primo = datetime.fromtimestamp(da).strftime("%Y-%m-%d")
    q["agente"] = {g: v for g, v in sorted(giorni_a.items()) if g >= primo}
    return q


def consigli(q, giorni):
    c = []
    pr_ci = [x for x in q["ci"] if x["flusso"] == "CI" and x["evento"] == "pull_request"]
    if len(pr_ci) >= 10:
        ann = sum(x["esito"] == "cancelled" for x in pr_ci) / len(pr_ci)
        if ann > 0.25:
            c.append(f"CI: {ann:.0%} delle corse sulle PR annullate da un invio nuovo mentre giravano. "
                     "Raggruppa le correzioni e invia una volta, quando il ramo è pronto.")
    per_pr = [n for _, n in corse_per_pr(q)]
    if per_pr and mediana(per_pr) > 4:
        c.append(f"CI: in mediana {mediana(per_pr):.0f} corse per PR unita: troppi giri per PR.")
    for corsia, soglia in (("leggera", 300), ("pesante", 1800)):
        xs = [x for x in q["cluster"] if x.get("corsia") == corsia]
        if len(xs) >= 3 and mediana([x["attesa"] for x in xs]) > soglia:
            c.append(f"Cluster, corsia {corsia}: attesa mediana in fila {minuti(mediana([x['attesa'] for x in xs]))}. "
                     "Restringi i lavori o spostali nell'altra corsia.")
    for nome, n, trovati in resa(q):
        if n >= 10 and trovati == 0:
            c.append(f"«{nome}»: {n} giri senza segnalazioni nel periodo: candidato a spegnersi o a restringersi.")
    rilanci = Counter(i for e in q["eventi"] if "rilanciat" in e for i in re.findall(r"#(\d+)", e.split("instabile")[-1]))
    for i, n in rilanci.items():
        if n >= 3:
            c.append(f"Il test instabile dell'issue #{i} ha chiesto {n} rilanci: va tolta la causa.")
    lenti = [(n, s) for n, s in job_lenti(q) if s > 25 * 60]
    if lenti:
        c.append("CI: job che in mediana passano i 25 minuti, i primi da accorciare: "
                 + "; ".join(f"{n} {minuti(s)}" for n, s in lenti[:4]) + ".")
    main = [x for x in q["ci"] if x["flusso"] == "CI" and x["ramo"] == "main" and x["evento"] == "push"]
    if len(main) >= 5 and sum(x["esito"] == "failure" for x in main) / len(main) > 0.15:
        c.append(f"main rosso in {sum(x['esito'] == 'failure' for x in main)} corse su {len(main)}: "
                 "i rossi che tornano vanno tolti alla radice.")
    for g, v in q["agente"].items():
        if v["chiamate"] >= 50 and v["cache_lettura"] / v["chiamate"] > 250_000:
            c.append(f"Agente, {g}: in media {v['cache_lettura'] / v['chiamate'] / 1000:.0f} mila token riletti per chiamata. "
                     "Contesto grande: chiudi l'area e riparti da una sessione nuova.")
    sv = len(q["sveglie"]) / max(giorni, 1)
    if sv > 30:
        c.append(f"Agente: {sv:.0f} risvegli al giorno: raccogli più avvisi per risveglio.")
    banchi = [x["banco"] for x in q["qualita"] if x.get("banco")]
    if len(banchi) >= 2:
        fisse = sorted({f for f, _ in banchi[-1]["sotto"]} & {f for f, _ in banchi[-2]["sotto"]})
        if fisse:
            ultima = [x for x in q["qualita"] if x.get("banco")][-1]
            c.append(f"Banco visivo: {len(fisse)} foto di main diverse dalla baseline sotto la soglia in più corse di fila "
                     f"(tornano in ogni PR, es. {', '.join(fisse[:3])}): baseline da rinfrescare dalla corsa {ultima['id']}.")
    seconde = Counter(f for b in banchi for f in b["secondi"])
    instabili = [f for f, n in seconde.most_common() if n >= 2]
    if instabili:
        c.append(f"Banco visivo: foto instabili su main (secondo scatto in più corse): {', '.join(instabili[:4])}: va tolta la causa nella scena.")
    rosse = Counter(r for x in q["qualita"] for a in x["a11y"] for r in a["rossi"])
    rosse.update(f for b in banchi for f in b["rosse"])
    ricorrenti = [r for r, n in rosse.most_common() if n >= 2]
    if ricorrenti:
        c.append(f"Rossi che tornano su main: {'; '.join(ricorrenti[:4])}.")
    m = sorted(q["main"], key=lambda x: x["t"])
    for k in ("S1", "S2", "S6"):
        xs = [x[k] for x in m if isinstance(x.get(k), (int, float))]
        if len(xs) >= 4 and xs[-1] > mediana(xs[:-1]) * 1.25:
            c.append(f"Prestazioni di main: {k} all'ultima misura {xs[-1]:.0f} ms contro una mediana di {mediana(xs[:-1]):.0f} ms.")
    return c


def corse_per_pr(q):
    """(PR unita, corse di CI del suo ramo mentre era aperta)."""
    tutte = leggi("ci", q["da"] - 14 * 86400)
    # Una PR aperta prima della prima corsa raccolta ha corse che il file non
    # ha: contarla darebbe 0 o una parte, e la mediana scenderebbe a 0. Una
    # PR unita ha sempre almeno una corsa: 0 vuol dire che mancano i dati.
    inizio = min((x["t"] for x in tutte if x["flusso"] == "CI"), default=None)
    out = []
    for p in q["pr"]:
        if not p.get("unita") or inizio is None or p["aperta"] - 3600 < inizio:
            continue
        n = sum(1 for x in tutte if x["flusso"] == "CI" and x["ramo"] == p["ramo"] and p["aperta"] - 3600 <= x["t"] <= p["t"] + 600)
        if n > 0:
            out.append((p, n))
    return out


def job_lenti(q):
    d = defaultdict(list)
    for x in q["ci"]:
        if x["flusso"] == "CI" and x["esito"] == "success":
            for j in x.get("job") or []:
                if j.get("e") == "success" and j.get("s") is not None:
                    d[j["n"]].append(j["s"])
    return sorted(((n, mediana(v)) for n, v in d.items() if len(v) >= 2), key=lambda x: -x[1])


TIPI_AVVISO = (("main rosso", "main rosso"), ("ROSSA", "prova sul cluster rossa"), ("rossa", "PR rossa"),
               ("robot ha committato", "foto del robot"), ("banco visivo", "banco visivo"),
               ("da leggere", "verde da leggere"), ("conflitto", "conflitto"), ("app vera", "app vera"),
               ("simulatore", "simulatore"), ("seconda lettura", "seconda lettura"), ("disco", "disco"))


def tipo_avviso(e):
    for chiave, nome in TIPI_AVVISO:
        if chiave in e:
            return nome
    return "altro"


def resa(q):
    """(controllo, esiti, segnalazioni) dei controlli automatici."""
    ev, cas = q["eventi"], q["casella"]
    sim = [e for e in ev if e.startswith("simulatore, ")]
    sim_s = [e for e in sim if "nessuna differenza nuova" not in e] + [e for e in cas if e.startswith("simulatore, ") and "nessuna differenza nuova" not in e]
    av = [e for e in ev if e.startswith("app vera, ")]
    av_s = [e for e in cas if e.startswith("app vera, ") and "cambi e" in e]
    pv = [e for e in ev if e.startswith("prova sul cluster verde")]
    pr = [e for e in cas if e.startswith("prova sul cluster ROSSA")]
    return [("confronto col simulatore a ogni PR", len(sim) + len(sim_s), len(sim_s)),
            ("app vera a ogni PR", len(av) + len(av_s), len(av_s)),
            ("prova presto sul cluster a ogni invio", len(pv) + len(pr), len(pr))]


def rapporto(giorni):
    q = calcola(giorni)
    dal = datetime.fromtimestamp(q["da"]).strftime("%d/%m %H:%M")
    r = [f"# Telemetria del flusso di lavoro: ultimi {giorni} giorni (dal {dal})", ""]

    r += ["## Cluster", ""]
    for corsia in ("pesante", "leggera"):
        xs = [x for x in q["cluster"] if x.get("corsia", "pesante") == corsia]
        if not xs:
            r.append(f"- Corsia {corsia}: nessun lavoro.")
            continue
        lav = sum(x["lavoro"] for x in xs)
        r.append(f"- Corsia {corsia}: {len(xs)} lavori, {ore(lav)} di lavoro ({lav / (giorni * 86400):.0%} del tempo), "
                 f"{ore(sum(x['attesa'] for x in xs))} in fila; attesa mediana {minuti(mediana([x['attesa'] for x in xs]))}, "
                 f"lavoro mediano {minuti(mediana([x['lavoro'] for x in xs]))}; rossi {sum(x['rc'] != 0 for x in xs)}.")
    per = defaultdict(list)
    for x in q["cluster"]:
        per[classe(x["nome"])].append(x)
    if per:
        r.append("- Per tipo: " + "; ".join(f"{k} {len(v)} (lavoro mediano {minuti(mediana([x['lavoro'] for x in v]))})"
                                            for k, v in sorted(per.items(), key=lambda kv: -len(kv[1]))) + ".")
        lunghi = sorted(q["cluster"], key=lambda x: -x["lavoro"])[:5]
        r.append("- I più lunghi: " + "; ".join(f"{x['nome']} {minuti(x['lavoro'])} (+{minuti(x['attesa'])} in fila)" for x in lunghi) + ".")

    r += ["", "## CI", ""]
    ci = [x for x in q["ci"] if x["flusso"] == "CI"]
    if ci:
        e = Counter(x["esito"] for x in ci)
        pr_ci = [x for x in ci if x["evento"] == "pull_request"]
        main = [x for x in ci if x["ramo"] == "main" and x["evento"] == "push"]
        verdi = [x["durata"] for x in ci if x["esito"] == "success" and x["tentativo"] == 1]
        r.append(f"- {len(ci)} corse ({len(pr_ci)} sulle PR, {len(main)} su main): {e['success']} verdi, "
                 f"{e['failure']} rosse, {e['cancelled']} annullate"
                 + (f" ({e['cancelled'] / len(ci):.0%})" if ci else "") + ".")
        r.append(f"- Una corsa verde dura in mediana {minuti(mediana(verdi))} (il 90% entro {minuti(quantile(verdi, 0.9))}); "
                 f"attesa in coda mediana {minuti(mediana([x['coda'] for x in ci]))}.")
        rami = Counter(x["ramo"] for x in pr_ci).most_common(5)
        if rami:
            r.append("- Più corse: " + ", ".join(f"{b} {n}" for b, n in rami) + ".")
        lenti = job_lenti(q)[:6]
        if lenti:
            r.append("- Job più lenti (mediana delle corse verdi): " + "; ".join(f"{n} {minuti(s)}" for n, s in lenti) + ".")
    altri = Counter(x["flusso"] for x in q["ci"] if x["flusso"] != "CI")
    if altri:
        r.append("- Altri flussi: " + ", ".join(f"{k} {n}" for k, n in altri.most_common(6)) + ".")
    if not q["ci"]:
        r.append("- Nessuna corsa raccolta.")

    r += ["", "## PR chiuse", ""]
    unite = [p for p in q["pr"] if p.get("unita")]
    if q["pr"]:
        cp = [n for _, n in corse_per_pr(q)]
        r.append(f"- {len(unite)} unite, {len(q['pr']) - len(unite)} chiuse senza unione; aperte in mediana "
                 f"{mediana([p['ore'] for p in unite]) or 0:.1f} h; corse di CI per PR unita: mediana "
                 f"{mediana(cp) or 0:.0f}, massimo {max(cp) if cp else 0}; commit di foto del robot: "
                 f"{sum(p['commit_robot'] for p in q['pr'])}.")
    else:
        r.append("- Nessuna PR chiusa.")

    r += ["", "## Controlli automatici: quanto rendono", ""]
    for nome, n, s in resa(q):
        r.append(f"- {nome}: {n} esiti, {s} con qualcosa da guardare.")
    rilanci = [e for e in q["eventi"] if "rilanciat" in e]
    r.append(f"- Rilanci di test instabili noti: {len(rilanci)}.")
    da_vedere = Counter(tipo_avviso(e) for e in q["eventi"] if "DA VEDERE" in e)
    r.append(f"- Avvisi da guardare: {sum(da_vedere.values())}" +
             (" (" + "; ".join(f"{k} {n}" for k, n in da_vedere.most_common(6)) + ")" if da_vedere else "") + ".")

    r += ["", "## Qualità", ""]
    main = [x for x in q["ci"] if x["flusso"] == "CI" and x["ramo"] == "main" and x["evento"] == "push"]
    inst = sum(1 for e in q["eventi"] if e.startswith("main rosso solo per test instabili"))
    veri = sum(1 for e in q["eventi"] if "DA VEDERE main rosso" in e)
    rossi_pr = sum(1 for e in q["eventi"] if re.search(r"DA VEDERE #\d+ \([^)]*\) rossa:", e))
    r.append(f"- main: {len(main)} corse, {sum(x['esito'] == 'failure' for x in main)} rosse "
             f"({veri} da guardare, {inst} solo per instabili noti).")
    r.append(f"- PR: {rossi_pr} rossi veri da correggere; {sum(1 for e in q['eventi'] if 'allarme' in e or 'PC delle prove' in e)} allarmi dei tempi di main nell'app vera.")
    m = sorted(q["main"], key=lambda x: x["t"])
    if m:
        parti = []
        for k, nome in (("S1", "digitazione"), ("S2", "cambio di nota"), ("S6", "avvio")):
            xs = [x[k] for x in m if isinstance(x.get(k), (int, float))]
            if xs:
                parti.append(f"{nome} {xs[0]:.0f} → {xs[-1]:.0f} ms (mediana {mediana(xs):.0f})")
        r.append(f"- Tempi di main nell'app vera, ultime {len(m)} versioni: " + "; ".join(parti) + ".")
    qb = [x for x in q["qualita"] if x.get("banco")]
    if qb:
        b = qb[-1]["banco"]
        r.append(f"- Banco visivo di main, {len(qb)} corse lette; l'ultima ({qb[-1]['sha']}): "
                 f"{b['uguali']}/{b['totale']} foto uguali, {len(b['rosse'])} rosse, {len(b['sotto'])} sotto la soglia, "
                 f"{len(b['secondi'])} al secondo scatto.")
    qa = [a for x in q["qualita"] for a in x["a11y"] if a.get("scene")]
    if qa:
        r.append(f"- Contrasto e tastiera su main: {len(qa)} giri; scene pulite in mediana "
                 f"{mediana([a['pulite'] for a in qa]):.0f} su {qa[-1]['scene']}; "
                 f"giri con rossi {sum(1 for a in qa if a['rossi'])}.")

    r += ["", "## Agente", ""]
    for g, v in q["agente"].items():
        r.append(f"- {g}: {v['chiamate']} chiamate; contesto riletto {v['cache_lettura'] / 1e6:.0f} M token "
                 f"({v['cache_lettura'] / max(v['chiamate'], 1) / 1000:.0f} mila per chiamata), scritto "
                 f"{v['cache_scrittura'] / 1e6:.1f} M, uscita {v['uscita'] / 1e6:.2f} M.")
    sv = Counter(x.get("motivo", "?") for x in q["sveglie"])
    r.append(f"- Risvegli: {sum(sv.values())}" + (" (" + ", ".join(f"{k} {n}" for k, n in sv.items()) + ")" if sv else "") + ".")

    r += ["", "## Dove intervenire", ""]
    c = consigli(q, giorni)
    r += [f"- {x}" for x in c] or ["- Niente sopra le soglie."]
    return "\n".join(r) + "\n"


def breve():
    q = calcola(1)
    parti = []
    for corsia in ("pesante", "leggera"):
        xs = [x for x in q["cluster"] if x.get("corsia", "pesante") == corsia]
        if xs:
            parti.append(f"{corsia} {len(xs)} lavori, fila mediana {minuti(mediana([x['attesa'] for x in xs]))}")
    ci = [x for x in q["ci"] if x["flusso"] == "CI"]
    righe = ["telemetria 24 h: cluster " + ("; ".join(parti) or "fermo")]
    if ci:
        ann = sum(x["esito"] == "cancelled" for x in ci) / len(ci)
        righe.append(f"  CI {len(ci)} corse, annullate {ann:.0%}, verde in mediana "
                     f"{minuti(mediana([x['durata'] for x in ci if x['esito'] == 'success']))}; risvegli {len(q['sveglie'])}")
    c = consigli(q, 1)
    if c:
        righe.append(f"  da guardare: {c[0]}" + (f" (+{len(c) - 1} nel rapporto: telemetria.sh rapporto)" if len(c) > 1 else ""))
    return "\n".join(righe)


def giornaliero():
    esiti = raccogli()
    print("; ".join(esiti))
    oggi = datetime.fromtimestamp(ORA)
    f = os.path.join(LOG, f"telemetria-{oggi:%Y-%m-%d}.md")
    if oggi.hour >= 7 and not os.path.exists(f):
        with open(f, "w") as out:
            out.write(rapporto(1))
            out.write("\n---\n\n" + rapporto(7).replace("# Telemetria", "# Telemetria (settimana)", 1))
        with open(os.path.join(STATO, "eventi.log"), "a") as ev:
            ev.write(f"{oggi:%m-%d %H:%M} telemetria: rapporto del giorno in {f}\n")
        print(f)


def main(a):
    if not a:
        print(__doc__)
        return 2
    if a[0] == "registra" and len(a) >= 2:
        registra(a[1], a[2:])
    elif a[0] == "raccogli":
        print("; ".join(raccogli()))
    elif a[0] == "rapporto":
        print(rapporto(int(a[1]) if len(a) > 1 else 1), end="")
    elif a[0] == "breve":
        print(breve())
    elif a[0] == "giornaliero":
        giornaliero()
    else:
        print("uso: telemetria.sh registra <tipo> k=v... | raccogli | rapporto [giorni] | breve | giornaliero")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
