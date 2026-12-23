"""telemetria_lavori.py: quanto costa un lavoro e dove va il suo tempo.

- I subagenti: i loro registri stanno in <sessione>/subagents/agent-*.jsonl,
  con accanto agent-*.meta.json (descrizione, modello, sforzo). Per ognuno
  token, chiamate, durata, ruolo e lavoro (il worktree che il compito nomina),
  tenuti in subagenti.json, separati dall'orchestratore (agente.json).
- Le tappe di un lavoro: ramo creato, primo invio, approvazione, unione."""
import glob
import json
import os
import re
from collections import Counter, defaultdict

from telemetria_base import ORA, STATO, carica, git, iso, leggi, mediana, minuti, pr_di, righe_datate, salva, senza_innesto, tipo_pr

PAUSA = 600  # fra due righe di registro più lontane di così l'agente non lavorava
QUANDO = re.compile(rb'"timestamp":"([^"]+)"')
CARTELLA = re.compile(r"\.claude/worktrees/([\w.-]*\w)")
RAMO = re.compile(r"\b(?:ramo|branch)\s+[`«\"']*((?:feat|fix|chore|docs|test|ci|perf|refactor|foto|build|style)/[\w.-]*\w)")
TOKEN = ("ingresso", "cache_lettura", "cache_scrittura", "uscita")


# --- subagenti --------------------------------------------------------------------

def ruolo(desc, tipo, scritture):
    """rilettura, scrittura o ricerca. `scritture`: ha usato Edit o Write, o il
    suo compito nomina un worktree (tanti scrivono coi comandi della shell, che
    di qui non si riconoscono)."""
    if re.search(r"rilett|rilegg|review", desc or "", re.I):
        return "rilettura"
    if tipo in ("Explore", "Plan") or not scritture:
        return "ricerca"
    return "scrittura"


def leggi_subagente(percorso, r):
    """Porta avanti il conto `r` di un subagente con le righe nuove del registro."""
    with open(percorso, "rb") as f:
        f.seek(r.get("pos", 0))
        while True:
            riga = f.readline()
            if not riga or not riga.endswith(b"\n"):
                break
            r["pos"] = f.tell()
            m = QUANDO.search(riga)
            t = iso(m[1].decode("ascii", "replace")) if m else None
            if t:
                r.setdefault("inizio", round(t))
                if 0 < t - r.get("fine", t) <= PAUSA:
                    r["attivo"] = round(r.get("attivo", 0) + t - r["fine"], 1)
                r["fine"] = max(r.get("fine", 0), t)
            # Il lavoro lo dice il compito, cioè il primo messaggio: un percorso
            # che compare dopo, per esempio nell'uscita di un comando, è di altri.
            compito = not r.get("compito") and b'"user"' in riga
            uso = b'"usage"' in riga and b'"assistant"' in riga
            if not (compito or uso):
                continue
            try:
                d = json.loads(riga)
            except ValueError:
                continue
            msg = d.get("message") or {}
            if compito and d.get("type") == "user":
                r["compito"] = 1
                testo = json.dumps(msg, ensure_ascii=False)
                if (m := CARTELLA.search(testo)):
                    r["lavoro"] = m[1]
                    # json.dumps scrive \n e \" come due caratteri: il ramo si cerca nel testo com'è.
                    if (b := RAMO.search(testo.replace('\\"', '"'))):
                        r["ramo"] = b[1]
            u = msg.get("usage")
            if d.get("type") != "assistant" or not isinstance(u, dict):
                continue
            r["scritture"] = r.get("scritture", 0) + sum(
                1 for b in msg.get("content") or [] if isinstance(b, dict) and b.get("type") == "tool_use"
                and b.get("name") in ("Edit", "Write", "NotebookEdit"))
            if d.get("effort"):
                r["effort"] = d["effort"]
            if str(msg.get("model", "")).startswith("claude"):
                r["modello"] = msg["model"]
            # Una risposta occupa più righe con lo stesso id: si conta una volta,
            # col conto più grande che porta.
            nuovo = [u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "output_tokens")]
            if msg.get("id") and msg["id"] == r.get("ultimo"):
                prima = r["ultimo_uso"]
            else:
                prima, r["ultimo"] = [0, 0, 0, 0], msg.get("id")
                r["chiamate"] = r.get("chiamate", 0) + 1
                r["ultimo_uso"] = prima
            for k, a, b in zip(TOKEN, prima, nuovo):
                r[k] = r.get(k, 0) + max(0, b - a)
            r["ultimo_uso"] = [max(a, b) for a, b in zip(prima, nuovo)]
    return r


def raccogli_subagenti(cartella):
    """I subagenti di ogni sessione del repo: solo i registri cresciuti."""
    tutti = carica("subagenti.json", {})
    toccati = 0
    for p in glob.glob(os.path.join(cartella, "*", "subagents", "agent-*.jsonl")):
        k = os.path.basename(p)[6:-6]
        r = tutti.get(k, {})
        try:
            mis = os.path.getsize(p)
            if mis == r.get("pos"):
                continue
            if mis < r.get("pos", 0):
                r = {}
            leggi_subagente(p, r)
        except OSError:
            continue
        try:
            with open(p[:-6] + ".meta.json") as f:
                meta = json.load(f)
        except (OSError, ValueError):
            meta = {}
        r["desc"] = (meta.get("description") or r.get("desc") or "?")[:80]
        r["effort"] = meta.get("effort") or r.get("effort")
        r["modello"] = r.get("modello") or meta.get("model")
        r["ruolo"] = ruolo(r["desc"], meta.get("agentType"), r.get("scritture") or r.get("lavoro"))
        tutti[k] = r
        toccati += 1
    salva("subagenti.json", {k: r for k, r in tutti.items() if r.get("fine", 0) > ORA - 60 * 86400})
    return f"subagenti: {toccati} registri letti"


def subagenti(da=0.0, a=None):
    """I subagenti finiti (o ancora in giro) nel periodo."""
    return [r for r in carica("subagenti.json", {}).values() if r.get("fine") and da <= r["fine"] < (a or ORA + 86400)]


def token(r):
    return sum(r.get(k, 0) for k in TOKEN)


# --- le PR coi dati che GitHub non dà ------------------------------------------------

def raccogli_estesi():
    """Per ogni PR unita, una volta sola: le righe cambiate e il primo commit suo."""
    noti = carica("pr-estesi.json", {})
    nuove, unioni = 0, None
    for p in leggi("pr"):
        if not p.get("unita") or "merge" in noti.get(str(p["n"]), {}):
            continue
        try:
            m = p.get("merge")
            if not m:
                if unioni is None:
                    righe = [r.split(" ", 1) for r in git("log", "--first-parent", "--format=%H %s", "origin/main").splitlines()]
                    unioni = {str(pr_di(s)): sha for sha, s in reversed(righe) if pr_di(s)}
                m = unioni.get(str(p["n"]))
            if not m or senza_innesto(m):
                continue
            quando = [int(x) for x in git("log", "--no-merges", "--format=%at", f"{m}^1..{m}").split()]
            stat = git("diff", "--shortstat", f"{m}^1", m)
            righe = sum(int(x) for x in re.findall(r"(\d+) (?:insertion|deletion)", stat))
        except RuntimeError:
            continue  # l'unione non è ancora in questo repo: alla prossima raccolta
        noti[str(p["n"])] = {"merge": m, "primo": min(quando, default=None), "righe": righe}
        nuove += 1
    salva("pr-estesi.json", noti)
    return f"PR misurate: {nuove}"


def grandezza(righe):
    return None if righe is None else "piccola" if righe <= 50 else "media" if righe <= 400 else "grande"


# --- tappe --------------------------------------------------------------------------

def stesso(r, ramo):
    """Il subagente (o il lavoro sul cluster) è di questo ramo."""
    return r.get("ramo") == ramo or r.get("lavoro") == ramo.rsplit("/", 1)[-1]


def lavori(da, a=None):
    """Ogni PR unita nel periodo con le sue tappe in secondi: `sviluppo` (dal
    ramo al primo invio), `correzioni` (dal primo invio all'ultima
    approvazione), `unione` (dall'approvazione all'unione), `ciclo` (tutto);
    in più `fila` sul cluster, `invii` dopo il primo e i subagenti."""
    a = a or ORA + 86400
    ev = righe_datate(os.path.join(STATO, "eventi.log"), da - 14 * 86400, ore=True)
    creati, inviati, lette = {}, {}, defaultdict(list)
    for t, e in ev:
        if (m := re.match(r"ramo nuovo (\S+)", e)):
            creati[m[1]] = t
        elif (m := re.match(r"inviato (\S+)", e)):
            inviati.setdefault(m[1], []).append(t)
        elif (m := re.match(r"letta #(\d+)\b", e)):
            lette[int(m[1])].append(t)
    ci = [x for x in leggi("ci", da - 14 * 86400) if x["flusso"] == "CI" and x["evento"] == "pull_request"]
    per_ramo = defaultdict(list)
    for x in ci:
        per_ramo[x["ramo"]].append(x)
    cluster = leggi("cluster", da - 14 * 86400)
    agenti, estesi = subagenti(da - 14 * 86400), carica("pr-estesi.json", {})
    out = []
    for p in leggi("pr", da):
        if not p.get("unita") or not da <= p["t"] < a:
            continue
        ramo, x = p["ramo"], estesi.get(str(p["n"]), {})
        # Un nome di ramo che torna (docs/todo, foto/…): solo ciò che è successo
        # dopo l'unione di prima, cioè al più due settimane fa e mai dopo la PR.
        miei = [r for r in agenti if stesso(r, ramo) and r["inizio"] <= p["t"] and r["inizio"] > p["aperta"] - 7 * 86400]
        inizio, certo = creati.get(ramo), True
        if not inizio or inizio > p["aperta"]:
            certo = False
            inizio = min([t for t in [x.get("primo"), *(r["inizio"] for r in miei)] if t and t <= p["aperta"]] or [p["aperta"]])
        corse = [c for c in per_ramo[ramo] if p["aperta"] - 3600 <= c["t"] <= p["t"] + 600]
        prima = [t for t in inviati.get(ramo, []) if inizio <= t <= p["t"]]
        invio = min(prima + [p["aperta"]])
        letta = [t for t in lette[p["n"]] if inizio <= t <= p["t"] + 60]
        letta = max(invio, min(max(letta), p["t"])) if letta else invio
        fila = [c for c in cluster if inizio <= c["t"] <= p["t"] and (c.get("ramo") == ramo or ramo.replace("/", "_") in c["nome"])]
        out.append({"n": p["n"], "ramo": ramo, "tipo": tipo_pr(p), "grande": grandezza(x.get("righe")), "da": inizio, "t": p["t"],
                    "aperta": p["aperta"], "certo": certo, "sviluppo": invio - inizio, "correzioni": letta - invio,
                    "unione": p["t"] - letta, "ciclo": p["t"] - inizio, "fila": sum(c["attesa"] for c in fila), "cluster": len(fila),
                    "invii": max(0, len({c["sha"] for c in corse}) - 1) if corse else None, "agenti": miei})
    return out


def mila(n):
    return f"{n / 1e6:.1f} M".replace(".", ",") if n >= 1e6 else f"{n / 1e3:.0f} mila"


def sezione(da):
    r = []
    ls = lavori(da)
    if ls:
        med = lambda k: minuti(mediana([x[k] for x in ls]))  # noqa: E731
        r.append(f"- Dal ramo all'unione: {med('ciclo')} in mediana su {len(ls)} lavori (fino al primo invio {med('sviluppo')}, "
                 f"poi fino all'approvazione {med('correzioni')}, poi fino all'unione {med('unione')}); invii dopo il primo "
                 f"{sum(x['invii'] or 0 for x in ls)}; in fila sul cluster {minuti(sum(x['fila'] for x in ls))} "
                 f"({sum(x['cluster'] for x in ls)} prove riconosciute); inizio ricostruito per {sum(not x['certo'] for x in ls)}.")
    ag = subagenti(da)
    if ag:
        per = defaultdict(list)
        for x in ag:
            per[x["ruolo"]].append(x)
        r.append("- Subagenti: " + "; ".join(
            f"{k} {len(v)}, {minuti(mediana([x.get('attivo', 0) for x in v]))} di lavoro e {mila(mediana([token(x) for x in v]))} token in mediana"
            for k, v in sorted(per.items(), key=lambda kv: -len(kv[1]))) + f"; in tutto {mila(sum(map(token, ag)))} token")
        costo = Counter()
        for x in ag:
            costo[x.get("lavoro") or "senza worktree"] += token(x)
        r[-1] += ", i più cari " + ", ".join(f"{k} {mila(n)}" for k, n in costo.most_common(3)) + "."
    df = leggi("difetti", da)
    if df:
        r.append(f"- Difetti trovati prima dell'unione o segnati a mano: {len(df)} ("
                 + ", ".join(f"{k} {n}" for k, n in Counter(x["chi"] for x in df).most_common())
                 + f"), {sum(x['dati'] for x in df)} con dati a rischio.")
    return r
