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

# Il compagno sta accanto a questo file: con `python3 -I` (la notte del cluster
# e il workflow dei rossi a caso) la cartella dello script non è nel percorso,
# e senza questa riga `prove-rosse` cadeva sull'import e il passo si saltava.
sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import telemetria_contesto as contesto  # noqa: E402

# Vuoti solo per `prove-rosse`, che la notte del cluster chiama senza archivio.
STATO = os.environ.get("FUB_STATO", "")
LOG = os.environ.get("FUB_LOG", "")
REPO = os.environ.get("FUB_REPO", "")
CLUSTER = os.environ.get("FUB_CLUSTER", "")
T = os.path.join(STATO, "telemetria")
if STATO:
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
    return ("—" if s is None else f"{s / 3600:.1f} h" if s >= 7200 else f"{s / 60:.0f} min" if s >= 60
            else f"{s:.0f} s")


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

# Un job che dura almeno tanto tiene anche i suoi passi (quelli da 20 s in su):
# per sapere cosa accorciare dentro i job lenti.
PASSI_DA = 600


def secondi(a, f):
    a, f = iso(a), iso(f)
    return round(f - a) if a and f else None


def job_di(corsa, tentativo):
    """I job di un tentativo di una corsa: id, nome, esito, durata; i passi
    per i job lunghi."""
    job = gh(["api", "--paginate", f"repos/{{owner}}/{{repo}}/actions/runs/{corsa}/attempts/{tentativo}/jobs?per_page=100",
              "--jq", ".jobs[] | {i: .id, n: .name, e: .conclusion, a: .started_at, f: .completed_at,"
              " p: [.steps[]? | {n: .name, a: .started_at, f: .completed_at}]}"])
    out = []
    for j in job:
        x = {"i": j["i"], "n": j["n"], "e": j["e"], "s": secondi(j["a"], j["f"])}
        if (x["s"] or 0) >= PASSI_DA:
            passi = [{"n": p["n"], "s": secondi(p["a"], p["f"])} for p in j.get("p") or []]
            x["p"] = [p for p in passi if (p["s"] or 0) >= 20]
        out.append(x)
    return out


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
                rec["job"] = job_di(c["id"], c["run_attempt"])
            except Exception:
                pass
        aggiungi("ci", rec)
        visti.add(k)
        nuovi += 1
    salva("ci-visti.json", sorted(visti)[-20000:])
    return f"ci: {nuovi} corse nuove"


# Un commit che porta dentro un altro ramo: «Merge branch 'x'», «Merge
# remote-tracking branch 'origin/x'». Un ramo diverso da main vuol dire che la
# PR portava il lavoro di un'altra (una catena).
MERGE_DI = re.compile(r"^Merge (?:remote-tracking )?branch '(?:origin/)?([^']+)'")


def raccogli_pr(cur):
    visti = set(carica("pr-visti.json", []))
    dal = datetime.fromtimestamp(cur.get("raccolta", ORA - 3 * 86400) - 86400).strftime("%Y-%m-%d")
    # GraphQL a mano: `gh pr list --json commits` chiede anche gli autori di
    # ogni commit e GitHub lo rifiuta oltre poche PR.
    prs = gh(["api", "graphql", "-F", f"q=repo:{{owner}}/{{repo}} is:pr is:closed author:@me closed:>={dal}",
              "-f", "query=query($q:String!){search(query:$q,type:ISSUE,first:100){nodes{... on PullRequest{"
              "number headRefName title createdAt closedAt mergedAt mergeCommit{oid} files(first:100){nodes{path}}"
              " commits(last:100){nodes{commit{messageHeadline}}}}}}}",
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
                        "commit": len(titoli), "commit_robot": sum(t.startswith(FOTO_ROBOT) for t in titoli),
                        "da": sorted({m[1] for t in titoli if (m := MERGE_DI.match(t))} - {"main", p["headRefName"]}),
                        # Per i difetti sfuggiti: la corsa di main che prova il
                        # commit d'unione e i file, che una correzione dopo ritocca.
                        "merge": ((p.get("mergeCommit") or {}).get("oid") or "")[:9] or None,
                        "file": [n["path"] for n in (p.get("files") or {}).get("nodes", [])]})
        visti.add(p["number"])
        nuovi += 1
    salva("pr-visti.json", sorted(visti)[-5000:])
    return f"pr: {nuovi} chiuse nuove"


def registri_agente():
    return os.path.expanduser("~/.claude/projects/" + re.sub(r"[^A-Za-z0-9]", "-", REPO))


def raccogli_contesto(cur):
    """Quanto riempiono il contesto i comandi dell'agente (telemetria_contesto)."""
    return contesto.raccogli(cur, registri_agente(), REPO, T)


def raccogli_agente(cur):
    """Chiamate e token per giorno dai registri di Claude Code del repo: quanto
    costa il contesto (la cache riletta a ogni chiamata) e quante chiamate."""
    cartella = registri_agente()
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


def memoria_corsia(xs):
    """Il picco di memoria dei lavori di una corsia, dove cl.sh lo misura (le
    corsie con un tetto): mediana e massimo, per tarare i tetti."""
    mb = [x["memoria"] for x in xs if isinstance(x.get("memoria"), int)]
    if not mb:
        return ""
    return f" Memoria: mediana {mediana(mb) / 1024:.1f} GB, al più {max(mb) / 1024:.1f} GB."


def sul_cluster(comando, ingresso=None):
    """Un comando di shell sul cluster, o qui nel local mode (comune.sh)."""
    if CLUSTER == "local":
        argv = ["bash", "-lc", comando]
    else:
        argv = ["ssh", "-o", "ConnectTimeout=8", "-o", "BatchMode=yes", CLUSTER, comando]
    return subprocess.run(argv, input=ingresso, capture_output=True, text=True, timeout=90)


def raccogli_prestazioni(cur):
    """I tempi di main nell'app vera (S1 digitazione, S2 cambio di nota, S6
    avvio) che aggiorna-pc.sh misura a ogni main nuovo sul cluster."""
    if not CLUSTER:
        return "main: nessun cluster"
    r = sul_cluster("bash -lc 'node -'", NODE_MAIN)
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


def raccogli_notte(cur):
    """Le notti su main del cluster (notte.sh): i numeri dei banchi dei tempi,
    quelli più lenti o più veloci delle notti prima, il confronto col
    simulatore. Una riga per notte, tenuta una volta sola."""
    if not CLUSTER:
        return "notte: nessun cluster"
    r = sul_cluster('for f in ~/fub-cluster/notte/*/numeri.json; do [ -f "$f" ] && cat "$f" && echo; done')
    visti = {(x["commit"], x["t"]) for x in leggi("notte")}
    nuove = 0
    for riga in r.stdout.splitlines():
        try:
            x = json.loads(riga)
        except ValueError:
            continue
        if (x.get("commit"), x.get("t")) in visti:
            continue
        x.pop("errori", None)
        aggiungi("notte", x)
        nuove += 1
    return f"notte: {nuove} nuove"


# Le misure della notte che il rapporto segue sempre, per nome: le più vicine a
# ciò che la persona sente nel disegno grande.
NOTTE_TENDENZA = (
    ("large/49900/apertura.openMs", "apertura del disegno da 49.900"),
    ("large/49900/select.passo_peggiore", "scelta"),
    ("large/49900/stroke.passo_peggiore", "tratto"),
    ("large/49900/undo.passo_peggiore", "Annulla"),
)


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


def somma_banco(a, b):
    """Il banco di più job (uno per luce) come uno solo."""
    if a is None:
        return b
    tot = lambda k: None if a[k] is None or b[k] is None else a[k] + b[k]
    return {"rosse": sorted(set(a["rosse"]) | set(b["rosse"])),
            "sotto": [list(x) for x in sorted({tuple(x) for x in a["sotto"] + b["sotto"]})],
            "secondi": sorted(set(a["secondi"]) | set(b["secondi"])),
            "uguali": tot("uguali"), "totale": tot("totale")}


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
        for j in banco + a11y:
            limite -= 1
            r = subprocess.run(["gh", "api", f'repos/{{owner}}/{{repo}}/actions/jobs/{j["i"]}/logs'],
                               cwd=REPO, capture_output=True, text=True, timeout=120)
            if r.returncode != 0:
                continue
            if j in banco:
                # Un job per luce: le foto si sommano.
                rec["banco"] = somma_banco(rec["banco"], leggi_banco(r.stdout))
            else:
                rec["a11y"].append({"job": j["n"], **leggi_a11y(r.stdout)})
        aggiungi("qualita", rec)
        visti.add(c["id"])
        nuovi += 1
    return f"qualità: {nuovi} corse di main lette"


# Le righe di un registro di job che nominano una prova rossa, per tipo: il
# nome è il primo gruppo, il secondo (se c'è) lo precisa.
PROVE_ROSSE = (
    ("cargo", re.compile(r"^\s*FAIL \[\s*[\d.]+s\] \(\s*\d+/\d+\) (\S+) (\S+)")),  # nextest
    ("cargo", re.compile(r"^test (\S+) \.\.\. FAILED")),  # cargo test (i motori in vendor)
    ("vitest", re.compile(r"^\s*FAIL\s+(\S+\.(?:test|spec)\.[cm]?[jt]sx?)(?: > (.+?))?\s*$")),
    ("playwright", re.compile(r"✘\s+\d+ \[[^\]]+\] › (.+?)(?: \([\d.]+m?s\))?\s*$")),
    ("movimento", re.compile(r"^\s*✗ ([\w.-]+) — ")),
    ("foto", re.compile(r"✗ ([\w.-]+\.png): \d+ pixel diversi")),
    ("a11y", re.compile(r"✗ ([\w.-]+) \((?:light|dark)\): \d+ violazion")),
    ("conformità", re.compile(r"^ROSSO (\S+) \[")),
    ("tsc", re.compile(r"^(\S+\.[cm]?tsx?)\(\d+,\d+\): error TS")),
    ("rustfmt", re.compile(r"^Diff in (?:/home/runner/work/Fub/Fub/)?(\S+?):\d+:")),
    ("documentazione", re.compile(r"^- (docs/\S+\.md): \d+ righe, limite \d+")),
)
ERRORE = re.compile(r"##\[error\](?!Process completed)(.+)|(panicked at .+|AssertionError.*|Error: .+|timed out.*|"
                    r"Timeout.*|No space left.*|ECONNRESET.*|error(?:\[E\d+\])?: (?!test run failed).+)")


def prove_rosse(testo, al_piu=12):
    """Le prove rosse di un registro di job: «tipo nome», senza doppioni. Senza
    nessuna riga riconosciuta, la prima riga d'errore coi numeri tolti, perché
    lo stesso guasto si riconosca di corsa in corsa; senza nemmeno quella, il
    passo del job che è caduto."""
    righe = [re.sub(r"\x1b\[[0-9;]*m", "", re.sub(r"^\d{4}-\d\d-\d\dT[\d:.]+Z ", "", r)) for r in testo.splitlines()]
    out = []
    for i, r in enumerate(righe):
        for tipo, rx in PROVE_ROSSE:
            m = rx.search(r)
            if m:
                out.append(f"{tipo} {m[1]}" + (f" {m[2]}" if m.lastindex and m.lastindex > 1 and m[2] else ""))
                break
        g = re.match(r"(\w+): \d+ cose fuori posto:", r)
        if g:  # i banchi dei disegni grandi e della griglia: una riga per caso
            for s in righe[i + 1:i + 9]:
                if not s.startswith("  "):
                    break
                parti = [x.strip() for x in s.split(":")]
                k = parti[0].split()[0] if parti[0] else "?"
                if k.isdigit() and len(parti) > 1 and parti[1]:
                    k += " " + parti[1].split()[0]
                out.append(f"banco {g[1]} {k}")
    out = list(dict.fromkeys(out))
    if out:
        return out[:al_piu]
    passo = None
    for r in righe:
        m = ERRORE.search(r)
        if m:
            return ["errore " + re.sub(r"\d+", "N", (m[1] or m[2]).strip())[:100]]
        if r.startswith("##[group]Run "):
            passo = r[len("##[group]Run "):].strip()[:80]
        elif r.startswith("##[error]Process completed") and passo:
            return ["passo " + passo]
    return []


def raccogli_rossi(cur, limite=40):
    """Il registro dei rossi: per ogni job caduto nella CI, le prove rosse lette
    dal suo registro. Il rapporto ne conta quelli a caso (lo stesso job passato
    sullo stesso commit) e quelli che tornano su più rami."""
    visti = {x["j"] for x in leggi("rossi")}
    nuovi = 0
    for c in sorted(leggi("ci", ORA - 3 * 86400), key=lambda c: -c["t"]):
        if c["flusso"] != "CI":
            continue
        job = c.get("job") or []
        if c["esito"] == "failure" and limite > 0 and not any(j.get("i") for j in job):
            # Una corsa raccolta prima che si tenesse l'id dei job.
            limite -= 1
            try:
                job = job_di(c["id"], c["tentativo"])
            except Exception:
                continue
        for j in job:
            if j.get("e") != "failure" or not j.get("i") or j["i"] in visti:
                continue
            if limite <= 0:
                return f"rossi: {nuovi} job letti, altri alla prossima raccolta"
            limite -= 1
            r = subprocess.run(["gh", "api", f'repos/{{owner}}/{{repo}}/actions/jobs/{j["i"]}/logs'], cwd=REPO,
                               capture_output=True, text=True, errors="replace", timeout=180)
            if r.returncode != 0 and c["t"] > ORA - 6 * 3600:
                continue  # registro non ancora pronto: alla prossima raccolta
            aggiungi("rossi", {"t": c["t"], "run": c["id"], "tentativo": c["tentativo"], "ramo": c["ramo"],
                               "evento": c["evento"], "sha": c["sha"], "job": j["n"], "j": j["i"], "s": j.get("s"),
                               "prove": prove_rosse(r.stdout) if r.returncode == 0 else ["(registro non disponibile)"]})
            visti.add(j["i"])
            nuovi += 1
    return f"rossi: {nuovi} job letti"


def raccogli():
    cur = carica("cursore.json", {})
    esiti = []
    for f in (raccogli_ci, raccogli_rossi, raccogli_pr, raccogli_agente, raccogli_contesto, raccogli_prestazioni, raccogli_qualita, raccogli_notte):
        try:
            esiti.append(f(cur))
        except Exception as e:  # una fonte giù non ferma le altre
            esiti.append(f"{f.__name__}: saltata ({str(e)[:120]})")
    cur["raccolta"] = round(ORA)
    salva("cursore.json", cur)
    return esiti


# --- eventi e casella -------------------------------------------------------------

def righe_datate(percorso, da, ore=False):
    """Le righe «MM-DD HH:MM testo» di un file degli strumenti, dall'istante
    `da`; l'anno è quello che non mette la riga nel futuro. Con `ore`, coppie
    (istante, testo)."""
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
                out.append((d.timestamp(), testo) if ore else testo)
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
    q["stalli"] = leggi("stallo", da)
    # La tendenza della notte guarda anche le notti prima del periodo.
    q["notte"] = sorted(leggi("notte", da - 13 * 86400), key=lambda x: x["t"])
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
    for corsia, soglia in (("leggera", 300), ("pesante", 1800), ("lunga", 3600)):
        xs = [x for x in q["cluster"] if x.get("corsia") == corsia]
        if len(xs) >= 3 and mediana([x["attesa"] for x in xs]) > soglia:
            c.append(f"Cluster, corsia {corsia}: attesa mediana in fila {minuti(mediana([x['attesa'] for x in xs]))}. "
                     "Restringi i lavori o spostali in un'altra corsia.")
    # Un lavoro di più di mezz'ora fuori dalla corsia lunga tiene ferma la sua
    # corsia; uno fermato dal tempo massimo era appeso, o lungo per natura.
    for corsia in ("leggera", "pesante"):
        lunghi = [x for x in q["cluster"] if x.get("corsia", "pesante") == corsia and x["lavoro"] > 1800 and x["rc"] != 124]
        if lunghi:
            c.append(f"Cluster, corsia {corsia}: {len(lunghi)} lavori oltre la mezz'ora "
                     f"({', '.join(x['nome'] for x in lunghi[:4])}{', …' if len(lunghi) > 4 else ''}): mandali con --lungo.")
    # I tetti di memoria delle corsie (cl.sh, FUB_LIMITI_*): un lavoro chiuso
    # per la memoria va ristretto, o il tetto rialzato.
    oom = [x for x in q["cluster"] if x.get("oom", 0) > 0]
    if oom:
        c.append(f"Cluster: {len(oom)} lavori con processi chiusi per il tetto di memoria della corsia "
                 f"({', '.join(x['nome'] for x in oom[:4])}{', …' if len(oom) > 4 else ''}): meno processi in parallelo, "
                 "o un tetto più alto in fub-strumenti-local.conf.")
    fermati = [x for x in q["cluster"] if x["rc"] == 124]
    if fermati:
        c.append(f"Cluster: {len(fermati)} lavori fermati dal tempo massimo della corsia "
                 f"({', '.join(x['nome'] for x in fermati[:4])}{', …' if len(fermati) > 4 else ''}): appesi, o da mandare con --lungo.")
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
    # Senza quelle che una più nuova ha sostituito nell'attesa: non provano niente.
    main = [x for x in q["ci"] if x["flusso"] == "CI" and x["ramo"] == "main" and x["evento"] == "push"
            and x["esito"] != "cancelled"]
    if len(main) >= 5 and sum(x["esito"] == "failure" for x in main) / len(main) > 0.15:
        c.append(f"main rosso in {sum(x['esito'] == 'failure' for x in main)} corse su {len(main)}: "
                 "i rossi che tornano vanno tolti alla radice.")
    for g, v in q["agente"].items():
        if v["chiamate"] >= 50 and v["cache_lettura"] / v["chiamate"] > 250_000:
            c.append(f"Agente, {g}: in media {v['cache_lettura'] / v['chiamate'] / 1000:.0f} mila token riletti per chiamata. "
                     "Contesto grande: chiudi l'area e riparti da una sessione nuova.")
    c += contesto.consigli(T, q["da"])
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
    rossi = rossi_letti(q)
    caso = Counter((p, x["job"]) for x in rossi if x["caso"] and not x["nota"] for p in x["prove"] or [x["job"]])
    for (p, job), n in [kv for kv in caso.most_common() if kv[1] >= 2][:4]:
        c.append(f"Rosso a caso {n} volte, non in instabili.txt: {p} ({job}): va tolta la causa, "
                 "o scritto lì con la sua issue perché il custode lo rilanci da solo.")
    persi = sum(x.get("s") or 0 for x in rossi if x["caso"])
    if persi > giorni * 90 * 60:
        c.append(f"Rossi a caso: {minuti(persi)} di job da rifare nel periodo, oltre al giro di attesa che ognuno aggiunge a una PR.")
    for p, n in larghi(rossi)[:3]:
        c.append(f"Rosso su {n} rami diversi: {p}: non viene dalle PR, va guardato su main.")
    lp = [(j, p, x) for j, p, x, _ in passi_lenti(q) if x > 10 * 60]
    if lp:
        c.append("CI: passi che in mediana passano i 10 minuti, da dividere in job paralleli o restringere a ciò che cambia: "
                 + "; ".join(f"{j} › {p[:50]} {minuti(x)}" for j, p, x in lp[:4]) + ".")
    tp = tempi_pr(q)
    if len(tp) >= 3:
        tot = sum(x["aperta"] for x in tp) or 1
        ag, rs = sum(x["agente"] for x in tp) / tot, sum(x["resto"] for x in tp) / tot
        if ag > 0.25:
            c.append(f"PR: il {ag:.0%} del tempo da aperte passa ad aspettare l'agente dopo un avviso: "
                     "gli avvisi vanno letti prima, o tolti quelli che non chiedono niente.")
        if rs > 0.4:
            c.append(f"PR: il {rs:.0%} del tempo da aperte non gira la CI e non aspetta l'agente né il manutentore "
                     "(il posto, il custode): guarda le PR ferme.")
    ir = [x for x in incroci(q, rossi) if x["rosso"] and x["sotto"]]
    if len(ir) >= 2:
        c.append(f"main rosso dopo {len(ir)} unioni incrociate (PR verde da sola, altre entrate in main dopo l'inizio della sua "
                 "ultima corsa: " + ", ".join(f"#{x['n']} dopo #{x['sotto'][0]}" for x in ir[:3]) + "): prima di unire, il "
                 "custode rifaccia la prova con l'ultimo main quando nel frattempo è entrata una PR della stessa parte.")
    cat, sole = catene(q)
    if len(cat) >= 3 and len(sole) >= 3:
        mc, ms = mediana([x["corse"] for x in cat]), mediana([x["corse"] for x in sole])
        if mc >= ms + 2:
            c.append(f"PR in catena: {mc:.0f} corse di CI in mediana ({sum(x['annullate'] for x in cat)} annullate in tutto) "
                     f"contro {ms:.0f} delle PR sole: tieni il lavoro in meno PR, o fai partire la CI di quelle sopra solo "
                     "quando entra quella sotto.")
    am = attese_manutentore(q)
    fermo = sum(x["f"] - max(x["a"], q["da"]) for x in am)
    if fermo > 2 * 3600:
        c.append(f"Ferme su una scelta del manutentore {ore(fermo)} nel periodo ("
                 + "; ".join(f"#{x['n']}: {x['cosa'][:60]}" for x in am[:3])
                 + "): se lo stesso tipo di scelta torna, chiedigli una regola fissa.")
    for tipo, x in ci_per_tipo(q).items():
        if tipo in ("documentazione", "strumenti") and len(x["durate"]) >= 2 and mediana(x["durate"]) > 15 * 60:
            c.append(f"CI: le PR di {NOME_TIPO[tipo]} aspettano in mediana {minuti(mediana(x['durate']))} di CI "
                     f"({mediana(x['eseguiti']) or 0:.0f} job eseguiti): la CI non salta i job che non le riguardano.")
    u = (q.get("notte") or [{}])[-1]
    if u.get("conferme"):
        c.append(f"Notte su main: {len(u['conferme'])} misure più lente due notti di fila sul PC Debian, "
                 f"la prima {u['conferme'][0]} ({u['peggiori'][u['conferme'][0]][0]:g} → {u['peggiori'][u['conferme'][0]][1]:g} ms): "
                 "cerca la PR che l'ha portata fra le ultime unite.")
    sf = sfuggiti(q["da"], ORA, rossi)
    mr = [x for x in sf if x["main"]]
    if mr:
        c.append("main rosso non a caso subito dopo l'unione di " + ", ".join(f"#{x['n']} ({x['main'][0]})" for x in mr[:3])
                 + ": il difetto è passato dalla PR, va visto perché la sua CI non l'ha preso.")
    k = [x for x in sf if x["corr"]]
    if len(sf) >= 5 and len(k) / len(sf) > 0.3:
        es = ", ".join(f"#{x['n']}→#{x['corr'][0]}" for x in k[:3])
        c.append(f"Difetti sfuggiti: {len(k)} PR unite su {len(sf)} ritoccate da una correzione entro 7 giorni sugli "
                 f"stessi file (es. {es}): più verifica prima dell'unione in quelle aree.")
    return c


def larghi(rossi):
    """(prova, rami) delle prove rosse su almeno tre rami diversi."""
    rami = defaultdict(set)
    for x in rossi:
        for p in x["prove"]:
            if not p.startswith("("):
                rami[p].add(x["ramo"])
    return sorted(((p, len(v)) for p, v in rami.items() if len(v) >= 3), key=lambda pv: -pv[1])


def corse_per_pr(q):
    """(PR unita, quante corse di CI del suo ramo mentre era aperta)."""
    return [(p, len(c)) for p, c in corse_pr(q)]


def corse_pr(q):
    """(PR unita, le corse di CI del suo ramo mentre era aperta), calcolate una
    volta per rapporto."""
    if "_corse_pr" in q:
        return q["_corse_pr"]
    tutte = leggi("ci", q["da"] - 14 * 86400)
    # Una PR aperta prima della prima corsa raccolta ha corse che il file non
    # ha: contarla darebbe 0 o una parte, e la mediana scenderebbe a 0. Una
    # PR unita ha sempre almeno una corsa: 0 vuol dire che mancano i dati.
    inizio = min((x["t"] for x in tutte if x["flusso"] == "CI"), default=None)
    out = []
    for p in q["pr"]:
        if not p.get("unita") or inizio is None or p["aperta"] - 3600 < inizio:
            continue
        corse = [x for x in tutte if x["flusso"] == "CI" and x["ramo"] == p["ramo"] and p["aperta"] - 3600 <= x["t"] <= p["t"] + 600]
        if corse:
            out.append((p, corse))
    q["_corse_pr"] = out
    return out


def job_lenti(q):
    d = defaultdict(list)
    for x in q["ci"]:
        if x["flusso"] == "CI" and x["esito"] == "success":
            for j in x.get("job") or []:
                if j.get("e") == "success" and j.get("s") is not None:
                    d[j["n"]].append(j["s"])
    return sorted(((n, mediana(v)) for n, v in d.items() if len(v) >= 2), key=lambda x: -x[1])


def passi_lenti(q):
    """(job, passo, mediana, giri) dei passi dentro i job lunghi, dai job verdi."""
    d = defaultdict(list)
    for x in q["ci"]:
        if x["flusso"] == "CI":
            for j in x.get("job") or []:
                if j.get("e") == "success":
                    for p in j.get("p") or []:
                        if p.get("s") is not None:
                            d[(j["n"], p["n"])].append(p["s"])
    return sorted(((j, p, mediana(v), len(v)) for (j, p), v in d.items() if len(v) >= 2), key=lambda x: -x[2])


def instabili_noti():
    """(issue, regex) di instabili.txt: i test che cadono a caso già noti."""
    out = []
    try:
        with open(os.path.join(os.environ.get("FUB_DIR") or os.path.dirname(os.path.abspath(__file__)), "instabili.txt")) as f:
            for riga in f:
                issue, _, rx = riga.rstrip("\n").partition("\t")
                if issue and not issue.startswith("#") and rx:
                    try:
                        out.append((issue, re.compile(rx)))
                    except re.error:
                        pass
    except OSError:
        pass
    return out


def verdi_dopo(da):
    """(commit, job) dei job rossi su main che la corsa di main dopo ha verdi,
    senza una correzione (fix, revert) entrata in mezzo: un rosso che se ne va
    da solo, quindi probabilmente a caso. Main non si rilancia sullo stesso
    commit, e senza questo ogni suo rosso a caso contava come un difetto
    passato dalla PR. Un indizio: la PR dopo può aver tolto la causa senza
    dirlo nel titolo."""
    corse = sorted((x for x in leggi("ci", da) if x["flusso"] == "CI" and x["ramo"] == "main"
                    and x["evento"] == "push" and x.get("job")), key=lambda x: x["t"])
    prs = leggi("pr", da)
    corsa = provate_da(prs, leggi("ci", da))
    correzioni = {corsa.get(p.get("merge")) for p in prs if p.get("unita") and re.match(r"(fix|revert)", p["titolo"], re.I)}
    out = set()
    for i, x in enumerate(corse):
        for j in x["job"]:
            if j.get("e") != "failure":
                continue
            for y in corse[i + 1:]:
                if y["sha"] == x["sha"]:
                    continue
                if y["sha"] in correzioni:
                    break
                e = next((k.get("e") for k in y["job"] if k["n"] == j["n"]), None)
                if e is None:
                    continue  # quel job lì non è corso: si guarda la corsa dopo
                if e == "success":
                    out.add((x["sha"], j["n"]))
                break
    return out


def rossi_letti(q):
    """I job rossi del periodo, ognuno con `caso`: lo stesso job è passato sullo
    stesso commit (un rilancio o un'altra corsa), quindi il rosso non veniva dal
    codice; con `dopo`, su main, verde alla corsa dopo senza una correzione
    (`verdi_dopo`); e con `nota`, l'issue di instabili.txt che lo copre."""
    verdi = {(x["sha"], j["n"]) for x in leggi("ci", q["da"] - 86400) for j in x.get("job") or [] if j.get("e") == "success"}
    dopo = verdi_dopo(q["da"] - 86400)
    noti = instabili_noti()
    out = []
    for r in leggi("rossi", q["da"]):
        testo = "\n".join(r["prove"])
        nota = next((i for i, rx in noti if testo and rx.search(testo)), None)
        out.append({**r, "caso": (r["sha"], r["job"]) in verdi, "dopo": (r["sha"], r["job"]) in dopo, "nota": nota})
    return out


# I tipi di prova che la notte sa rifare (notte.sh): le altre (cargo, tsc, un
# errore senza nome) restano solo nel rapporto.
RIFACIBILI = ("foto", "a11y", "movimento", "vitest", "banco")


def da_riprodurre(giorni=7, al_piu=6):
    """I rossi a caso degli ultimi `giorni` che la notte rifà sotto carico: le
    prove rosse dei job passati da soli (`rossi_letti`), di un tipo che sa
    rifare, non ancora rifatte da una notte dopo l'ultima volta che sono
    cadute. Prima quelle cadute più volte."""
    da = ORA - giorni * 86400
    visti = {}
    for r in rossi_letti({"da": da}):
        if not (r["caso"] or r["dopo"]):
            continue
        for p in r["prove"]:
            if p.split()[0] in RIFACIBILI:
                t, n = visti.get(p, (0, 0))
                visti[p] = (max(t, r["t"]), n + 1)
    rifatte = {}
    for x in leggi("notte", da):
        for i in x.get("instabili") or []:
            rifatte[i["prova"]] = max(rifatte.get(i["prova"], 0), x["t"])
    lista = [p for p, (t, _) in visti.items() if rifatte.get(p, 0) < t]
    lista.sort(key=lambda p: (-visti[p][1], -visti[p][0]))
    return lista[:al_piu]


def tempi_pr(q):
    """Dove va il tempo di ogni PR unita: in coda prima di aprirla (dall'evento
    «in coda»), poi minuto per minuto da aperta a unita: ferma su una scelta
    del manutentore (`attese_manutentore`), la CI che gira, ad aspettare
    l'agente (da un avviso DA VEDERE alla risposta: «letta», un invio che fa
    partire la CI, l'unione) o il resto (il posto, il custode)."""
    ev = righe_datate(os.path.join(STATO, "eventi.log"), q["da"] - 3 * 86400, ore=True)
    ci = [x for x in leggi("ci", q["da"] - 3 * 86400) if x["flusso"] == "CI" and x.get("durata") is not None]
    scelte = defaultdict(list)
    for x in attese_manutentore(q):
        scelte[x["n"]].append((x["a"], x["f"]))
    out = []
    for p in q["pr"]:
        if not p.get("unita"):
            continue
        a, f, n = p["aperta"], p["t"], p["n"]
        corse = [(x["t"] - x["durata"], x["t"]) for x in ci if x["ramo"] == p["ramo"] and x["t"] >= a and x["t"] - x["durata"] <= f]
        if not corse:
            continue  # corse non raccolte: i conti sarebbero falsi
        risposte = sorted([t for t, e in ev if re.match(rf"(letta|unita) #{n}\b", e)] + [s for s, _ in corse] + [f])
        attese = [(t, next((r for r in risposte if r > t), f)) for t, e in ev if e.startswith(f"DA VEDERE #{n} ") and a <= t <= f]
        messi = [t for t, e in ev if e == f"in coda {p['ramo']}" and t <= a + 60]
        conta = Counter()
        for m in range(int(a) + 30, int(f), 60):
            conta["manutentore" if any(x <= m < y for x, y in scelte[n]) else "ci" if any(x <= m < y for x, y in corse)
                  else "agente" if any(x <= m < y for x, y in attese) else "resto"] += 60
        out.append({"n": n, "coda": max(0, a - max(messi)) if messi else None, "aperta": f - a,
                    "ci": conta["ci"], "agente": conta["agente"], "manutentore": conta["manutentore"], "resto": conta["resto"]})
    return out


# I file che tante PR toccano senza che una correzione dica qualcosa
# sull'altra: generati, foto, documentazione, tetti.
GENERICI = re.compile(r"\.(png|jpe?g|svg|webp)$|(^|/)(Cargo\.lock|package-lock\.json)$|^docs/|^\.github/scripts/source-size-ceilings"
                      r"|^apps/client/theme/author/|^apps/client/src/theme/scrittoio/[^/]+\.css$|^apps/client/bench/conformita/.*\.json$")


def provate_da(prs, corse):
    """{commit d'unione: commit della corsa di main che lo prova}. Su main gira
    una corsa alla volta, e una più nuova sostituisce quella in attesa
    (`cancelled`): un'unione senza una corsa finita la prova la prima finita
    dopo di lei, insieme alle altre unioni di mezzo."""
    finite = {x["sha"] for x in corse if x["flusso"] == "CI" and x["ramo"] == "main" and x["evento"] == "push"
              and x["esito"] in ("success", "failure")}
    out, dopo = {}, None
    for p in sorted((p for p in prs if p.get("unita") and p.get("merge")), key=lambda p: p["t"], reverse=True):
        dopo = p["merge"] if p["merge"] in finite else dopo
        if dopo:
            out[p["merge"]] = dopo
    return out


def sfuggiti(da, a, rossi=None):
    """Le PR unite in [da, a) di cui si sanno i file, coi difetti sfuggiti:
    main rosso non a caso alla corsa che prova la loro unione (a parte, in
    `main_caso`, quello verde alla corsa dopo: probabilmente a caso), e una PR di
    correzione (fix, revert) unita entro 7 giorni che ritocca gli stessi file
    non generici. Un indizio, non una prova: la correzione può riguardare
    altro nello stesso file."""
    prs = [p for p in leggi("pr", da - 86400) if p.get("unita") and p.get("file") is not None]
    unite = [p for p in prs if da <= p["t"] < a]
    rossi = rossi if rossi is not None else rossi_letti({"da": da - 86400})
    main_rossi, main_caso = defaultdict(list), defaultdict(list)
    for r in rossi:
        if r["ramo"] == "main" and r["evento"] == "push" and not r["caso"]:
            (main_caso if r.get("dopo") else main_rossi)[r["sha"]] += r["prove"] or [r["job"]]
    corsa = provate_da(prs, leggi("ci", da - 86400))
    out = []
    for p in unite:
        propri = {x for x in p["file"] if not GENERICI.search(x)}
        corr = [c["n"] for c in prs if c["n"] != p["n"] and p["t"] < c["t"] <= p["t"] + 7 * 86400
                and re.match(r"(fix|revert)", c["titolo"], re.I) and propri & set(c["file"])]
        provata = corsa.get(p.get("merge"), "-")
        out.append({"n": p["n"], "main": main_rossi.get(provata, []), "main_caso": main_caso.get(provata, []), "corr": corr})
    return out


# Le parti del repo, per il tipo di una PR: la prima che prende il file.
PARTI = (("documentazione", re.compile(r"^docs/|\.md$")), ("strumenti", re.compile(r"^\.claude/")),
         ("CI", re.compile(r"^\.github/")), ("interfaccia", re.compile(r"^apps/client/")),
         ("Rust", re.compile(r"^(crates|vendor|esempi|tools|fuzz)/|^Cargo\.(toml|lock)$")))


NOME_TIPO = {"documentazione": "sola documentazione", "strumenti": "soli strumenti"}


def parti(file):
    """Le parti del repo che i file toccano, documentazione esclusa: quella
    accompagna ogni tipo di PR."""
    return {next((nome for nome, rx in PARTI if rx.search(f)), "altro") for f in file} - {"documentazione"}


def tipo_pr(p):
    s = parti(p.get("file") or [])
    return "documentazione" if not s else next(iter(s)) if len(s) == 1 else "misto"


def ci_per_tipo(q):
    """Per tipo di PR unita (`tipo_pr`): quante PR, e delle loro corse verdi al
    primo tentativo la durata e i job eseguiti e saltati: dice se la CI salta
    davvero ciò che una PR non tocca."""
    d = defaultdict(lambda: {"pr": 0, "durate": [], "eseguiti": [], "saltati": []})
    for p, corse in corse_pr(q):
        if p.get("file") is None:
            continue
        x = d[tipo_pr(p)]
        x["pr"] += 1
        for c in corse:
            if c["esito"] == "success" and c["tentativo"] == 1 and c.get("durata") is not None:
                x["durate"].append(c["durata"])
                if c.get("job"):
                    x["eseguiti"].append(sum(j.get("e") in ("success", "failure") for j in c["job"]))
                    x["saltati"].append(sum(j.get("e") == "skipped" for j in c["job"]))
    return dict(sorted(d.items(), key=lambda kv: -kv[1]["pr"]))


def catene(q):
    """(in catena, sole) fra le PR unite con le corse raccolte: in catena una
    PR che ha aspettato un'altra (dipende.sh, o il custode che l'ha allineata
    quando l'altra è entrata) o che ne portava dentro il ramo. Per ognuna le
    corse di CI, quelle annullate da un invio nuovo e le ore da aperta."""
    ev = righe_datate(os.path.join(STATO, "eventi.log"), q["da"] - 7 * 86400)
    segnate = {int(m[1] or m[2]) for e in ev
               if (m := re.search(r"^dipende #(\d+) aspetta|#(\d+): unite le PR che aspettava", e))}
    out = ([], [])
    for p, corse in corse_pr(q):
        x = {"n": p["n"], "corse": len(corse), "annullate": sum(c["esito"] == "cancelled" for c in corse), "ore": p.get("ore")}
        out[0 if p["n"] in segnate or p.get("da") else 1].append(x)
    return out


def incroci(q, rossi):
    """Per ogni PR unita con le corse raccolte, le PR entrate in main fra
    l'inizio della sua ultima corsa di CI e la sua unione: main è cambiato
    sotto di lei e la sua CI non l'ha visto. `stessi`: quelle che toccano una
    sua stessa parte (`parti`); `rosso`: le prove di main rosse non a caso
    alla corsa che prova la sua unione (`sfuggiti`)."""
    unite = [p for p in leggi("pr", q["da"] - 86400) if p.get("unita")]
    sf = {x["n"]: x["main"] for x in sfuggiti(q["da"], ORA, rossi)}
    out = []
    for p, corse in corse_pr(q):
        prima = [c for c in corse if c["evento"] == "pull_request" and c.get("durata") is not None and c["t"] <= p["t"] + 60]
        if not prima:
            continue
        ultima = max(prima, key=lambda c: c["t"])
        inizio = ultima["t"] - ultima["durata"]
        sotto = [o for o in unite if o["n"] != p["n"] and inizio < o["t"] < p["t"]]
        mie = parti(p.get("file") or [])
        out.append({"n": p["n"], "sotto": [o["n"] for o in sotto],
                    "stessi": [o["n"] for o in sotto if mie & parti(o.get("file") or [])], "rosso": sf.get(p["n"], [])})
    return out


def attese_manutentore(q):
    """Le attese su una scelta del manutentore, da eventi.log (dipende.sh
    --manutentore e --deciso): PR, cosa, inizio e fine; fine è la scelta, la
    chiusura della PR, o adesso se aspetta ancora (`ancora`)."""
    ev = righe_datate(os.path.join(STATO, "eventi.log"), q["da"] - 14 * 86400, ore=True)
    chiuse = {p["n"]: p["t"] for p in leggi("pr", q["da"] - 14 * 86400)}
    aperte, out = {}, []
    for t, e in ev:
        m = re.match(r"chiesto al manutentore #(\d+): (.*)", e)
        if m:
            aperte.setdefault(int(m[1]), (t, m[2]))
            continue
        m = re.match(r"deciso dal manutentore #(\d+)", e)
        if m and int(m[1]) in aperte:
            a, cosa = aperte.pop(int(m[1]))
            out.append({"n": int(m[1]), "cosa": cosa, "a": a, "f": t, "ancora": False})
    for n, (a, cosa) in aperte.items():
        f = chiuse.get(n)
        out.append({"n": n, "cosa": cosa, "a": a, "f": f if f and f > a else ORA, "ancora": not (f and f > a)})
    return [x for x in out if x["f"] >= q["da"]]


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
    for corsia in ("pesante", "leggera", "lunga"):
        xs = [x for x in q["cluster"] if x.get("corsia", "pesante") == corsia]
        if not xs:
            r.append(f"- Corsia {corsia}: nessun lavoro.")
            continue
        lav = sum(x["lavoro"] for x in xs)
        r.append(f"- Corsia {corsia}: {len(xs)} lavori, {ore(lav)} di lavoro ({lav / (giorni * 86400):.0%} del tempo), "
                 f"{ore(sum(x['attesa'] for x in xs))} in fila; attesa mediana {minuti(mediana([x['attesa'] for x in xs]))}, "
                 f"lavoro mediano {minuti(mediana([x['lavoro'] for x in xs]))}; rossi {sum(x['rc'] != 0 for x in xs)}."
                 + memoria_corsia(xs))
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
        pl = passi_lenti(q)[:6]
        if pl:
            r.append(f"- Passi più lenti dentro i job da {PASSI_DA // 60} minuti in su (mediana dei job verdi): "
                     + "; ".join(f"{j} › {p[:50]} {minuti(x)}" for j, p, x, _ in pl) + ".")
    altri = Counter(x["flusso"] for x in q["ci"] if x["flusso"] != "CI")
    if altri:
        r.append("- Altri flussi: " + ", ".join(f"{k} {n}" for k, n in altri.most_common(6)) + ".")
    if not q["ci"]:
        r.append("- Nessuna corsa raccolta.")

    r += ["", "## Rossi", ""]
    rossi = rossi_letti(q)
    if rossi:
        caso = [x for x in rossi if x["caso"]]
        r.append(f"- {len(rossi)} job rossi letti ({sum(x['ramo'] == 'main' for x in rossi)} su main): {len(caso)} a caso "
                 f"(lo stesso job verde sullo stesso commit: {minuti(sum(x.get('s') or 0 for x in caso))} di job da rifare, "
                 f"{sum(1 for x in caso if x['nota'])} già in instabili.txt), "
                 f"{sum(1 for x in rossi if x.get('dopo') and not x['caso'])} su main verdi alla corsa dopo senza una correzione "
                 f"(probabilmente a caso), {sum(1 for x in rossi if not x['caso'] and not x.get('dopo'))} da un difetto "
                 "o non ancora rilanciati.")
        cc = Counter(p for x in caso for p in x["prove"] or [x["job"]])
        if cc:
            r.append("- A caso più spesso: " + "; ".join(f"{p} ×{n}" for p, n in cc.most_common(6)) + ".")
        lg = larghi(rossi)
        if lg:
            r.append("- Rossi su più rami: " + "; ".join(f"{p} ({n} rami)" for p, n in lg[:6]) + ".")
    else:
        r.append("- Nessun job rosso letto nel periodo.")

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
    tp = tempi_pr(q)
    if tp:
        tot = sum(x["aperta"] for x in tp) or 1
        cd = [x["coda"] for x in tp if x["coda"] is not None]
        r.append(f"- Dove va il tempo di una PR unita ({len(tp)} con le corse raccolte): in coda prima di aprirla "
                 f"{minuti(mediana(cd)) + ' in mediana' if cd else '— (si misura dai rami messi in coda da adesso)'}; "
                 f"aperta {minuti(mediana([x['aperta'] for x in tp]))} in mediana, di cui la CI che gira "
                 f"{sum(x['ci'] for x in tp) / tot:.0%}, ad aspettare l'agente dopo un avviso {sum(x['agente'] for x in tp) / tot:.0%}, "
                 f"su una scelta del manutentore {sum(x['manutentore'] for x in tp) / tot:.0%}, "
                 f"il resto (posto, custode) {sum(x['resto'] for x in tp) / tot:.0%}.")

    r += ["", "## Catene, incroci e attese", ""]
    cat, sole = catene(q)

    def gruppo(g):
        if not g:
            return "nessuna"
        return (f"{len(g)}, corse di CI {mediana([x['corse'] for x in g]):.0f} in mediana "
                f"({sum(x['annullate'] for x in g)} annullate in tutto), aperte {mediana([x['ore'] for x in g]) or 0:.1f} h in mediana")
    r.append(f"- PR unite in catena (aspettavano un'altra PR o ne portavano il ramo): {gruppo(cat)}; sole: {gruppo(sole)}.")
    inc = incroci(q, rossi)
    if inc:
        mossi = [x for x in inc if x["sotto"]]
        ir = [x for x in mossi if x["rosso"]]
        r.append(f"- main cambiato sotto una PR fra l'inizio della sua ultima corsa e l'unione: {len(mossi)} su {len(inc)} "
                 f"({sum(1 for x in mossi if x['stessi'])} con una PR della stessa parte); main rosso non a caso dopo un incrocio: {len(ir)}"
                 + (" (" + "; ".join(f"#{x['n']} dopo " + ", ".join(f"#{o}" for o in x["sotto"][:3]) + f": {x['rosso'][0]}"
                                     for x in ir[:3]) + ")" if ir else "") + ".")
    am = attese_manutentore(q)
    if am:
        fermo = [x["f"] - max(x["a"], q["da"]) for x in am]
        ancora = [x for x in am if x["ancora"]]
        r.append(f"- Ferme su una scelta del manutentore: {len(am)} {'attesa' if len(am) == 1 else 'attese'}, {ore(sum(fermo))} in tutto, {minuti(mediana(fermo))} "
                 "in mediana (" + "; ".join(f"#{x['n']} {x['cosa'][:50]}" for x in am[:4]) + ")"
                 + ("; aspettano ancora: " + ", ".join(f"#{x['n']}" for x in ancora) if ancora else "") + ".")
    else:
        r.append("- Ferme su una scelta del manutentore: nessuna segnata (dipende.sh <pr> --manutentore \"<cosa>\").")
    cpt = ci_per_tipo(q)
    if cpt:
        r.append("- CI per tipo di PR unita (corsa verde al primo tentativo in mediana; job eseguiti e saltati in mediana): "
                 + "; ".join(f"{t} {x['pr']} PR, {minuti(mediana(x['durate']))}"
                             + (f", {mediana(x['eseguiti']):.0f} eseguiti e {mediana(x['saltati']):.0f} saltati" if x["eseguiti"] else "")
                             for t, x in cpt.items()) + ".")

    r += ["", "## Controlli automatici: quanto rendono", ""]
    for nome, n, s in resa(q):
        r.append(f"- {nome}: {n} esiti, {s} con qualcosa da guardare.")
    rilanci = [e for e in q["eventi"] if "rilanciat" in e]
    r.append(f"- Rilanci di test instabili noti: {len(rilanci)}.")
    da_vedere = Counter(tipo_avviso(e) for e in q["eventi"] if "DA VEDERE" in e)
    r.append(f"- Avvisi da guardare: {sum(da_vedere.values())}" +
             (" (" + "; ".join(f"{k} {n}" for k, n in da_vedere.most_common(6)) + ")" if da_vedere else "") + ".")

    r += ["", "## Qualità", ""]
    # Senza quelle che una più nuova ha sostituito nell'attesa: non provano niente.
    main = [x for x in q["ci"] if x["flusso"] == "CI" and x["ramo"] == "main" and x["evento"] == "push"
            and x["esito"] != "cancelled"]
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

    r += notte(q)

    sf = sfuggiti(q["da"], ORA, rossi)
    if sf:
        mr = [x for x in sf if x["main"]]
        k = [x for x in sf if x["corr"]]
        mc = [x for x in sf if x["main_caso"] and not x["main"]]
        riga = (f"- Difetti sfuggiti, {len(sf)} PR unite coi file noti: {len(mr)} con main rosso non a caso subito dopo"
                + (" (" + "; ".join(f"#{x['n']}: {x['main'][0]}" for x in mr[:3]) + ")" if mr else "")
                + (f", altre {len(mc)} con main rosso tornato verde alla corsa dopo (probabilmente a caso: "
                   + "; ".join(f"#{x['n']}: {x['main_caso'][0]}" for x in mc[:3]) + ")" if mc else "")
                + f", {len(k)} ritoccate da una correzione entro 7 giorni sugli stessi file"
                + (" (" + ", ".join(f"#{x['n']}→#{x['corr'][0]}" for x in k[:5]) + ")" if k else ""))
        prima = sfuggiti(q["da"] - giorni * 86400, q["da"])
        if prima:
            riga += (f"; nel periodo prima {sum(1 for x in prima if x['main'])} e "
                     f"{sum(1 for x in prima if x['corr'])} su {len(prima)}")
        r.append(riga + ". Per le PR più recenti le correzioni possono ancora arrivare.")
    else:
        r.append("- Difetti sfuggiti: ancora nessuna PR unita coi file raccolti.")

    r += ["", "## Agente", ""]
    for g, v in q["agente"].items():
        r.append(f"- {g}: {v['chiamate']} chiamate; contesto riletto {v['cache_lettura'] / 1e6:.0f} M token "
                 f"({v['cache_lettura'] / max(v['chiamate'], 1) / 1000:.0f} mila per chiamata), scritto "
                 f"{v['cache_scrittura'] / 1e6:.1f} M, uscita {v['uscita'] / 1e6:.2f} M.")
    sv = Counter(x.get("motivo", "?") for x in q["sveglie"])
    r.append(f"- Risvegli: {sum(sv.values())}" + (" (" + ", ".join(f"{k} {n}" for k, n in sv.items()) + ")" if sv else "") + ".")
    if q["stalli"]:
        r.append(f"- Lavoro fermo senza pausa (avviso di stallo.sh): {len(q['stalli'])} volte.")
    r += contesto.sezione(T, q["da"])

    r += ["", "## Dove intervenire", ""]
    c = consigli(q, giorni)
    r += [f"- {x}" for x in c] or ["- Niente sopra le soglie."]
    return "\n".join(r) + "\n"


def notte(q):
    """Le righe della notte su main: l'ultima notte, i peggioramenti confermati
    e la tendenza delle misure principali sulle ultime notti."""
    n = q["notte"]
    if not n:
        return ["- Notte su main: ancora nessuna notte raccolta (notte.sh)."]
    u = n[-1]
    quando = datetime.fromtimestamp(u["t"]).strftime("%d/%m %H:%M")
    esiti = (u.get("esiti") or {}).items()
    fermi = [k for k, e in esiti if e.get("rc") and (e["rc"] == 124 or e.get("referti") == 0)]
    rossi = [k for k, e in esiti if e.get("rc") and k not in fermi]
    sim = u.get("sim") or {}
    righe = [f"- Notte su main, ultima il {quando} su {u['commit'][:9]}: {len(u.get('numeri') or {})} misure, "
             f"più lente due notti di fila {len(u.get('conferme') or [])}, più lente solo stanotte "
             f"{len(u.get('peggiori') or {}) - len(u.get('conferme') or [])}, più veloci {len(u.get('migliori') or {})}"
             + (f"; banchi non arrivati in fondo: {', '.join(fermi)}" if fermi else "")
             + (f"; banchi rossi per le loro soglie: {', '.join(rossi)}" if rossi else "")
             + (f"; simulatore {sim['righe']} righe di differenza ({sim.get('nuove', '—')} nuove, {sim.get('tolte', '—')} tolte)" if sim else "")
             + "."]
    if u.get("conferme"):
        righe.append("- Più lente due notti di fila: " + "; ".join(
            f"{k} {u['peggiori'][k][1]:g} ms (prima {u['peggiori'][k][0]:g})" for k in u["conferme"][:6]) + ".")
    parti = []
    for k, nome in NOTTE_TENDENZA:
        xs = [x["numeri"][k] for x in n if k in (x.get("numeri") or {})]
        if len(xs) >= 2:
            parti.append(f"{nome} {xs[0]:.0f} → {xs[-1]:.0f} ms")
    if parti:
        righe.append(f"- Tendenza sulle ultime {len(n)} notti: " + "; ".join(parti) + ".")
    giri = [(x["commit"][:9], x["giro_lungo"]) for x in n if x.get("giro_lungo")]
    if giri:
        righe.append("- Giro lungo nell'app vera (memoria ed elementi della pagina per giro, schede chiuse): " + "; ".join(
            f"{c} {g.get('giri', '?')} giri, memoria {g.get('giri.pendenza.MiB', 0):+.1f} MiB, "
            f"elementi {g.get('giri.elementi.pendenza', 0):+.1f}" for c, g in giri[-4:]) + ".")
    rifatte = [i for x in n for i in x.get("instabili") or []]
    if rifatte:
        righe.append("- Rossi a caso rifatti di notte sotto carico: " + "; ".join(
            f"{i['prova']} rosso {i['rossi']} volte su {i['giri']} ({i['esito']})" for i in rifatte[-8:]) + ".")
    return righe


def breve():
    q = calcola(1)
    parti = []
    for corsia in ("pesante", "leggera", "lunga"):
        xs = [x for x in q["cluster"] if x.get("corsia", "pesante") == corsia]
        if xs:
            parti.append(f"{corsia} {len(xs)} lavori, fila mediana {minuti(mediana([x['attesa'] for x in xs]))}")
    ci = [x for x in q["ci"] if x["flusso"] == "CI"]
    righe = ["telemetria 24 h: cluster " + ("; ".join(parti) or "fermo")]
    if ci:
        ann = sum(x["esito"] == "cancelled" for x in ci) / len(ci)
        caso = [x for x in rossi_letti(q) if x["caso"]]
        righe.append(f"  CI {len(ci)} corse, annullate {ann:.0%}, verde in mediana "
                     f"{minuti(mediana([x['durata'] for x in ci if x['esito'] == 'success']))}; job rossi a caso {len(caso)}; "
                     f"risvegli {len(q['sveglie'])}")
    k = contesto.breve(T, q["da"])
    if k:
        righe.append(k)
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
    if a[0] == "prove-rosse":
        # Le prove rosse di un registro letto da stdin, una per riga: la notte
        # del cluster giudica le sue prove con lo stesso lettore della CI.
        print("\n".join(prove_rosse(sys.stdin.read(), al_piu=100)))
        return 0
    if not (STATO and LOG and REPO):
        print("telemetria: mancano FUB_STATO, FUB_LOG o FUB_REPO (telemetria.sh li dà)", file=sys.stderr)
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
    elif a[0] == "da-riprodurre":
        print("\n".join(da_riprodurre()))
    else:
        print("uso: telemetria.sh registra <tipo> k=v... | raccogli | rapporto [giorni] | breve | giornaliero"
              " | da-riprodurre | prove-rosse < registro")
        return 2
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
