"""telemetria_base.py: ciò che i moduli della telemetria hanno in comune:
l'archivio (righe JSON in $FUB_STATO/telemetria), le date, GitHub, le
statistiche e il tipo di una PR. Nessun comando: lo leggono gli altri."""
import contextlib
import fcntl
import json
import os
import re
import statistics
import subprocess
import sys
import time
from datetime import datetime

# Vuoti solo per `prove-rosse`, che la notte del cluster chiama senza archivio.
STATO = os.environ.get("FUB_STATO", "")
LOG = os.environ.get("FUB_LOG", "")
REPO = os.environ.get("FUB_REPO", "")
CLUSTER = os.environ.get("FUB_CLUSTER", "")
T = os.path.join(STATO, "telemetria")
if STATO:
    os.makedirs(T, exist_ok=True)
ORA = time.time()


# --- archivio ---------------------------------------------------------------

def aggiungi(tipo, rec):
    """Una riga in fondo, in una scrittura sola. Se l'ultima è rimasta a metà
    (un'interruzione, il disco pieno) prima si va a capo: si perde quella, non
    anche la nuova."""
    with open(os.path.join(T, f"{tipo}.jsonl"), "ab+") as f:
        capo = b""
        if f.seek(0, os.SEEK_END):
            f.seek(-1, os.SEEK_END)
            capo = b"" if f.read(1) == b"\n" else b"\n"
        f.write(capo + (json.dumps(rec, ensure_ascii=False) + "\n").encode())


def leggi(tipo, da=0.0):
    p = os.path.join(T, f"{tipo}.jsonl")
    if not os.path.exists(p):
        return []
    out = []
    with open(p, encoding="utf-8", errors="replace") as f:
        for riga in f:
            try:
                r = json.loads(riga)
            except ValueError:
                continue
            if isinstance(r, dict) and r.get("t", 0) >= da:
                out.append(r)
    return out


def carica(nome, vuoto, cartella=None):
    """Un file JSON intero, o `vuoto` se non c'è. Uno rotto non passa per vuoto
    in silenzio: si mette da parte e si dice."""
    p = os.path.join(cartella or T, nome)
    try:
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return vuoto
    except ValueError:
        via = f"{p}.rotto-{datetime.fromtimestamp(ORA):%Y%m%d-%H%M%S}"
        try:
            os.replace(p, via)
        except FileNotFoundError:
            return vuoto
        print(f"telemetria: {nome} era illeggibile, messo da parte in {via}: si riparte da vuoto", file=sys.stderr)
        with open(os.path.join(STATO, "eventi.log"), "a") as ev:
            ev.write(f"{datetime.fromtimestamp(ORA):%m-%d %H:%M} telemetria: {nome} illeggibile, messo da parte in {via}\n")
        return vuoto


def salva(nome, dati, cartella=None):
    """Tutto o niente, con un nome provvisorio di questo processo solo."""
    p = os.path.join(cartella or T, nome)
    nuovo = f"{p}.{os.getpid()}.nuovo"
    try:
        with open(nuovo, "w", encoding="utf-8") as f:
            json.dump(dati, f, ensure_ascii=False)
        os.replace(nuovo, p)
    finally:
        if os.path.exists(nuovo):
            os.remove(nuovo)


@contextlib.contextmanager
def lucchetto(nome):
    """Vero se nessun altro processo lo tiene; si apre da solo se chi lo tiene muore."""
    with open(os.path.join(T, f"{nome}.lucchetto"), "w") as f:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            yield False
            return
        yield True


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


def git(*args, timeout=60):
    """L'uscita di un comando git nel repo; un errore solleva."""
    r = subprocess.run(["git", "-C", REPO, *args], capture_output=True, text=True, errors="replace", timeout=timeout)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip()[:200])
    return r.stdout


PR_UNITA = re.compile(r"^Merge pull request #(\d+)\b|^.* \(#(\d+)\)$")


def pr_di(soggetto):
    """Il numero della PR che un commit di main unisce, o None: un'unione a due
    genitori, o un commit solo «titolo (#n)» (dal 2026-12-23)."""
    m = PR_UNITA.match(soggetto)
    return int(m[1] or m[2]) if m else None


def senza_innesto(commit):
    """Vero per una PR unita in un commit solo di cui questo repo non ha
    (ancora) i commit del ramo: innesta, comune.sh."""
    genitori, _, corpo = git("log", "-1", "--format=%P%x1f%b", commit).partition("\x1f")
    return len(genitori.split()) == 1 and "Testa del ramo: " in corpo


def leggi_pr(da=0.0):
    """Le PR chiuse, col commit dell'unione anche per le più vecchie, dove
    GitHub non era ancora stato interrogato su quello (pr-estesi.json)."""
    noti = carica("pr-estesi.json", {})
    return [p if p.get("merge") else {**p, "merge": noti.get(str(p["n"]), {}).get("merge")} for p in leggi("pr", da)]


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
