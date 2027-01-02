"""telemetria_assetti.py: con quali impostazioni si lavorava, e che cosa è
cambiato nei numeri dopo ogni cambio.

Un assetto è l'insieme delle impostazioni di un momento; dura da un cambio al
successivo. I cambi stanno in cambi.jsonl, uno per PR o per scelta, e vengono da:
- le unioni in main che toccano strumenti, skill, regole, ci.yml e scelte del
  manutentore (git, col titolo della PR);
- le impostazioni di questa macchina (i valori FUB_* di VOCI_ENV, il modo, le
  corsie), guardate a ogni raccolta;
- i registri di Claude Code: skill lanciata, modello ed effort di chi guida;
- `telemetria.sh cambio`, per ciò che si dice soltanto.

Il criterio del ritocco, che si annota ma non apre un assetto:
- in uno script o in ci.yml, un cambio di soli commenti, spazi, righe vuote o
  nomi dei passi;
- in una skill o in una pagina di regole, al più RITOCCO_PAROLE parole aggiunte o
  tolte (spostarle o mandarle a capo non conta), se fra loro non c'è un numero
  né una parola che cambia una regola (non, mai, solo, never, only, most…);
- uno strumento che non tocca il giro del lavoro (STRUMENTI_FUORI: la telemetria
  stessa, la notte, l'installazione…), e la skill che non è in uso.
Un valore scritto uguale a quello di serie non è un cambio.

Un fatto (una PR, una corsa, un lavoro) appartiene all'assetto in cui comincia;
uno a cavallo di un cambio non entra nel confronto (`osserva`). Il legame si calcola
dagli orari quando serve, così vale anche per il passato e per un cambio
annotato dopo."""
import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime

from telemetria_base import ORA, STATO, aggiungi, carica, git, leggi, mediana, minuti, pr_di, quantile, righe_datate, salva, tipo_pr
from telemetria_difetti import rossi_letti, sfuggiti
from telemetria_lavori import lavori, mila, subagenti, token

# --- le misure ----------------------------------------------------------------------

# nome: (titolo, gruppo, verso buono, forma). Forma: tempo, conto, token, quota.
MISURE = {
    "ciclo": ("dal ramo all'unione", "velocità", "giù", "tempo"),
    "aperta": ("PR da aperta a unita", "velocità", "giù", "tempo"),
    "correzioni": ("dal primo invio all'approvazione", "velocità", "giù", "tempo"),
    "ci": ("corsa verde sulle PR", "velocità", "giù", "tempo"),
    "corse": ("corse della CI per PR", "velocità", "giù", "conto"),
    "annullate": ("corse sulle PR annullate", "velocità", "giù", "quota"),
    "fila": ("attesa in fila sul cluster", "velocità", "giù", "tempo"),
    "subagente": ("lavoro di un subagente", "velocità", "giù", "tempo"),
    "token": ("token di un subagente", "velocità", "giù", "token"),
    "contesto": ("contesto riletto per chiamata", "velocità", "giù", "token"),
    "rossa": ("PR con la prima corsa rossa", "qualità", "giù", "quota"),
    "main": ("PR con main rosso dopo", "qualità", "giù", "quota"),
    "sfuggiti": ("PR riparate entro 2 giorni", "qualità", "giù", "quota"),
}
TUTTE = tuple(MISURE)

# Quanto si aspetta un fatto, in ore, prima di chiamarlo lungo: copre circa l'85%
# dei casi veri (22/12/2026). Vale uguale prima e dopo il cambio, vedi `finestre`.
# `main` e `sfuggiti` si sanno solo dopo l'unione: tre ore e due giorni in più.
ATTESA = {"ciclo": 16, "aperta": 8, "correzioni": 8, "ci": 2, "corse": 8, "annullate": 2, "fila": 1, "subagente": 3, "token": 3,
          "contesto": 1, "rossa": 3, "main": 11, "sfuggiti": 56}
APERTO = float("inf")  # il valore di un fatto non ancora finito, o finito oltre l'attesa: più lungo di tutti
_CI = ("ci", "ciclo", "aperta", "correzioni", "corse", "annullate", "rossa", "main", "sfuggiti")
_PR = ("ciclo", "aperta", "correzioni", "corse", "annullate", "rossa", "main", "sfuggiti")
_CLUSTER = ("fila", "ciclo", "subagente")
_SESSIONE = ("ciclo", "correzioni", "contesto")
_LAVORO = tuple(m for m in TUTTE if m not in ("ci",))

# Le impostazioni di questa macchina che contano: valore di serie e misure che
# possono muovere. Solo queste si leggono: mai indirizzi, percorsi o segreti.
VOCI_ENV = {
    "FUB_MAX_AREE": ("3", TUTTE), "FUB_MAX_PR": ("8", TUTTE),
    "FUB_PROVA_AUTO": ("1", _CLUSTER + _PR), "FUB_APP_VERA": ("0", _CLUSTER + _PR),
    "FUB_SIMULATORE": ("0", _CLUSTER + _PR), "FUB_NOTTE": ("1", _CLUSTER),
    "FUB_CUSTODE_PASSO": ("180", _PR), "FUB_CUSTODE_RACCOLTA": ("600", _PR + _SESSIONE),
    "FUB_VITEST_WORKERS": ("8", _CLUSTER), "FUB_LIMITI_PESANTE": ("", _CLUSTER),
    "FUB_LIMITI_LEGGERA": ("", _CLUSTER), "FUB_LIMITI_LUNGA": ("", _CLUSTER),
}
VOCI = {"modo": _CLUSTER, "corsie": _CLUSTER, "skill": _LAVORO, "agenti": TUTTE, "modello": _LAVORO, "effort": _LAVORO,
        "ci.yml": _CI, "strumenti delle PR": _PR, "strumenti del cluster": _CLUSTER,
        "strumenti della sessione": _SESSIONE, "regole": _LAVORO, "scelta": TUTTE,
        **{k: v[1] for k, v in VOCI_ENV.items()}}


def ambiti(voce):
    return VOCI.get("skill" if voce.startswith("testo di ") else voce, TUTTE)


# --- il criterio del ritocco ------------------------------------------------------------

RITOCCO_PAROLE = 6
PESANTI = {"no", "non", "mai", "solo", "sempre", "senza", "almeno", "massimo", "ogni", "prima", "dopo", "not", "never", "only",
           "always", "without", "must", "most", "least", "every", "once", "before", "after", "until", "except", "none"}
STRUMENTI_FUORI = re.compile(r"^(telemetria.*|README\.md|instabili\.txt|aggiorna-.*|installa\.sh|foto-foglio\.cjs|notte\.sh|"
                             r"todo-unione\.py|piano-stato\.py|pulisci\.sh|fub\.sh|env\.sh|corpo\.sh)$")
STRUMENTI_CLUSTER = {"cl.sh", "prova.sh", "app-vera.sh", "simulatore.sh", "deb.sh", "modo.sh"}
STRUMENTI_SESSIONE = re.compile(r"^(sveglia|stallo|casella|stato|compatta|hook-.*)\.sh$")


def codice(testo):
    return [r for r in (x.strip() for x in testo.splitlines()) if r and not r.startswith("#") and not re.match(r"(- )?name:", r)]


def ritocco_testo(prima, dopo):
    p, d = (Counter(re.findall(r"[\w'’-]+", x.lower())) for x in (prima, dopo))
    diff = list(((p - d) + (d - p)).elements())
    return len(diff) <= RITOCCO_PAROLE and not any(w in PESANTI or re.search(r"\d", w) for w in diff)


def voce_file(percorso):
    """La voce dell'assetto a cui un file appartiene, o None."""
    b = os.path.basename(percorso)
    if percorso == ".github/workflows/ci.yml":
        return "ci.yml"
    if percorso in ("AGENTS.md", "CLAUDE.md"):
        return "regole"
    if (m := re.match(r"\.claude/skills/(fub-coder|fub-orchestrator)/SKILL\.md$", percorso)):
        return "testo di " + m[1]
    if percorso.startswith(".claude/strumenti/") and not STRUMENTI_FUORI.match(b):
        return ("strumenti del cluster" if b in STRUMENTI_CLUSTER else
                "strumenti della sessione" if STRUMENTI_SESSIONE.match(b) else "strumenti delle PR")
    return None


def ritocco(percorso, prima, dopo):
    if percorso.endswith(".md"):
        return ritocco_testo(prima, dopo)
    return codice(prima) == codice(dopo)


# --- i cambi da git ------------------------------------------------------------------------

SCELTE = "docs/project/scelte-temporanee.md"
DECISIONI = "docs/project/decisioni.md"
ORCHESTRATORE = ".claude/skills/fub-orchestrator/SKILL.md"
PERCORSI = (".claude/strumenti", ".claude/skills/fub-coder", ".claude/skills/fub-orchestrator", "AGENTS.md", "CLAUDE.md",
            ".github/workflows/ci.yml", SCELTE, DECISIONI)
METODO = re.compile(r"agent|sessione|giri|\bPR\b|\bCI\b|prove|foto|ram[oi]\b|macOS|Windows|modello|effort|rilettur", re.I)
NUMERI = {"uno": 1, "un": 1, "due": 2, "tre": 3, "quattro": 4, "cinque": 5, "sei": 6, "sette": 7, "otto": 8}


def com_era(commit, percorso):
    try:
        return git("show", f"{commit}:{percorso}")
    except RuntimeError:
        return ""


def titoli_scelte(testo, percorso):
    """I titoli in grassetto delle scelte sul modo di lavorare."""
    if percorso == DECISIONI:
        testo = (re.search(r"^## Flusso di lavoro$(.*?)(?=^## |\Z)", testo, re.M | re.S) or [0, ""])[1]
    t = {re.sub(r"\s+", " ", x).rstrip(":.") for x in re.findall(r"^- \*\*(.+?)\*\*", testo, re.M | re.S)}
    return t if percorso == DECISIONI else {x for x in t if METODO.search(x)}


def limite_agenti(commit):
    """Quanti subagenti insieme vuole fub-orchestrator: la scelta temporanea
    «<N> subagenti insieme», se c'è, o il numero scritto nella skill."""
    m = re.search(r"^- \*\*(\w+) subagenti insieme", com_era(commit, SCELTE), re.M | re.I)
    if m and (n := NUMERI.get(m[1].lower()) or (int(m[1]) if m[1].isdigit() else None)):
        return n
    m = re.search(r"At most (\d+) running at once", com_era(commit, ORCHESTRATORE))
    return int(m[1]) if m else None


def cambio_di_merge(m):
    """Le voci che un'unione in main cambia, coi ritocchi a parte."""
    voci, piccoli = {}, []
    for f in git("diff", "--name-only", "--no-renames", f"{m}^1", m, "--", *PERCORSI).split("\n"):
        if not f:
            continue
        if f in (SCELTE, DECISIONI):
            p, d = (titoli_scelte(com_era(c, f), f) for c in (f"{m}^1", m))
            if d - p or p - d:
                voci["scelta"] = "; ".join([f"«{x[:60]}»" for x in sorted(d - p)] + [f"tolta «{x[:60]}»" for x in sorted(p - d)])
            continue
        v = voce_file(f)
        if not v:
            continue
        if ritocco(f, com_era(f"{m}^1", f), com_era(m, f)):
            piccoli.append(f)
        else:
            voci[v] = m[:9]
    prima, dopo = limite_agenti(f"{m}^1"), limite_agenti(m)
    if dopo is not None and prima is not None and prima != dopo:
        voci["agenti"] = dopo
    return voci, piccoli


def cambi_da_git(dal, ricostruito):
    """Le righe di cambi.jsonl delle unioni in main dopo il commit `dal`, o degli
    ultimi 21 giorni."""
    portata = [f"{dal}..origin/main"] if dal else ["--since=21.days", "origin/main"]
    out = []
    for r in git("log", "--first-parent", "--reverse", "--format=%H%x1f%ct%x1f%s%x1f%b%x1e", *portata, "--", *PERCORSI).split("\x1e"):
        if not r.strip():
            continue
        m, t, s, b = r.strip("\n").split("\x1f")
        voci, piccoli = cambio_di_merge(m)
        if not voci and not piccoli:
            continue
        # Il titolo della PR: nel corpo di un'unione a due genitori, nel titolo
        # di un commit solo.
        pr = pr_di(s)
        titolo = next((x for x in b.splitlines() if x.strip()), s) if s.startswith("Merge pull request") else re.sub(r" \(#\d+\)$", "", s)
        out.append({"t": int(t), "testo": titolo[:140], "pr": pr, "voci": voci,
                    **({} if voci else {"ritocco": True}), **({"ricostruito": True} if ricostruito else {})})
    return out


# --- i cambi dalle sessioni e dalle impostazioni -----------------------------------------------

def nota_ora(ore, t, uso, modello, effort):
    """Conta una chiamata dell'orchestratore nella sua ora: token, modello, effort."""
    h = ore.setdefault("ore", {}).setdefault(str(int(t // 3600 * 3600)), {"chiamate": 0, "riletti": 0, "uscita": 0, "con": {}})
    h["chiamate"] += 1
    h["riletti"] += uso.get("cache_read_input_tokens") or 0
    h["uscita"] += uso.get("output_tokens") or 0
    if str(modello or "").startswith("claude"):
        k = f"{modello} {effort or '?'}"
        h["con"][k] = h["con"].get(k, 0) + 1


SKILL = re.compile(rb"<command-name>/(fub-(?:coder|orchestrator))</command-name>")


def nota_skill(ore, t, nome):
    s = ore.setdefault("skill", [])
    if [round(t), nome] not in s:
        s.append([round(t), nome])
        s.sort()


def cambi_da_sessioni(ore):
    """Skill, modello ed effort di chi guida, da tutte le ore note. Un modello o
    un effort conta quando è il più usato di due ore di lavoro di fila: una
    domanda sola fatta con un altro non è un assetto. Si rifà intero ogni volta,
    perché la conferma arriva dopo; ciò che c'è già lo scarta `scrivi`."""
    out, prima = [], None
    for t, nome in ore.get("skill", []):
        if nome != prima:
            out.append({"t": t, "testo": f"skill {prima or '?'} → {nome}", "voci": {"skill": nome}})
        prima = nome
    serie = []
    for h, x in sorted(ore.get("ore", {}).items(), key=lambda kv: int(kv[0])):
        if x["con"] and x["chiamate"] >= 10 and int(h) + 3600 <= ORA:
            serie.append((int(h), max(x["con"], key=x["con"].get).split(" ")))
    for i, voce in enumerate(("modello", "effort")):
        ora = None
        for j, (h, con) in enumerate(serie):
            v = con[i]
            if v in (ora, "?") or (ora is not None and (j + 1 >= len(serie) or serie[j + 1][1][i] != v)):
                continue
            if ora is not None:
                out.append({"t": h, "testo": f"{voce} {ora} → {v}", "voci": {voce: v}})
            ora = v
    return out


def impostazioni():
    """I valori di adesso delle impostazioni di questa macchina."""
    e = os.environ
    v = {k: (e.get(k) or serie) for k, (serie, _) in VOCI_ENV.items() if not k.startswith("FUB_LIMITI") and k != "FUB_VITEST_WORKERS"}
    v["modo"] = e.get("FUB_MODO") or "cluster"
    if v["modo"] == "local":
        v.update({k: e.get(k) or VOCI_ENV[k][0] for k in ("FUB_VITEST_WORKERS", "FUB_LIMITI_PESANTE", "FUB_LIMITI_LEGGERA", "FUB_LIMITI_LUNGA")})
    v["corsie"] = " ".join(["pesante"] * bool(e.get("FUB_CLUSTER_CLONE")) + ["leggera"] * bool(e.get("FUB_CLUSTER_CLONE_LEGGERO"))
                           + ["lunga"] * bool(e.get("FUB_CLUSTER_CLONE_LUNGO")))
    return v


def cambi_da_conf(percorso):
    """Il passato delle impostazioni: i commenti «# AAAA-MM-GG: …» della conf
    seguiti da un valore di VOCI_ENV. Solo il giorno è certo (mezzogiorno)."""
    out, nota = [], None
    try:
        righe = open(percorso, errors="replace").read().splitlines()
    except OSError:
        return out
    for r in righe:
        if (m := re.match(r"# (\d{4}-\d\d-\d\d): ", r)):
            nota = m[1]
        elif (m := re.match(r"(FUB_\w+)=[\"']?([^\"'#]*)", r)) and nota:
            k, val = m[1], m[2].strip()
            if k in VOCI_ENV and val != VOCI_ENV[k][0]:
                t = datetime.strptime(nota + " 12", "%Y-%m-%d %H").timestamp()
                if t < ORA:
                    out.append({"t": round(t), "testo": f"{k} {VOCI_ENV[k][0]} → {val}", "voci": {k: val}, "ricostruito": True, "giorno": True})
        elif not r.startswith("#"):
            nota = None
    return out


def cambi_di_modo():
    """Il passato del modo cluster/local, dagli eventi degli strumenti e dal modo
    annotato in ogni prova."""
    visti = [(t, "local" if e.startswith("local mode:") else "cluster") for t, e in
             righe_datate(os.path.join(STATO, "eventi.log"), 0, ore=True) if e.startswith(("local mode:", "modo cluster:"))]
    visti += [(x["t"] - x["lavoro"] - x["attesa"], x.get("modo", "cluster")) for x in leggi("cluster")]
    out, ora = [], "cluster"
    for t, v in sorted(visti):
        if v != ora:
            ora = v
            out.append({"t": round(t), "testo": f"modo {v}", "voci": {"modo": v}, "ricostruito": True})
    return out


def rilegge_sessioni(cartella, ore):
    """Una volta sola: skill, modello ed effort ora per ora dai registri interi."""
    visti = set()
    for nome in sorted(os.listdir(cartella) if os.path.isdir(cartella) else []):
        if not nome.endswith(".jsonl"):
            continue
        with open(os.path.join(cartella, nome), "rb") as f:
            for riga in f:
                sk = SKILL.search(riga) if b'"user"' in riga else None
                if not sk and not (b'"usage"' in riga and b'"assistant"' in riga):
                    continue
                try:
                    d = json.loads(riga)
                    t = datetime.fromisoformat(d["timestamp"].replace("Z", "+00:00")).timestamp()
                except (ValueError, KeyError, TypeError):
                    continue
                m = d.get("message") or {}
                if sk and d.get("type") == "user":
                    nota_skill(ore, t, sk[1].decode())
                elif isinstance(m.get("usage"), dict) and m.get("id") not in visti and t > ORA - 30 * 86400:
                    visti.add(m.get("id"))
                    nota_ora(ore, t, m["usage"], m.get("model"), d.get("effort"))


def scrivi(righe):
    """Aggiunge i cambi che non ci sono già (stesso istante, voci e PR) e li
    torna, con un nome che li indica: giorno e ora, e una lettera se nello stesso
    minuto ce n'è già uno. Un giro interrotto si rifà senza doppioni."""
    def chiave(c):
        return json.dumps([c["t"], c["voci"], c.get("pr"), c.get("atteso")], sort_keys=True)
    ci_sono = leggi("cambi")
    usati, noti, nuovi = {c["id"] for c in ci_sono}, {chiave(c) for c in ci_sono}, []
    for r in sorted(righe, key=lambda r: r["t"]):
        if chiave(r) in noti:
            continue
        base = datetime.fromtimestamp(r["t"]).strftime("%m%d-%H%M")
        r["id"] = next(x for x in [base] + [base + c for c in "bcdefghijklmnopqrstuvwxyz"] + [base + str(r["t"])] if x not in usati)
        usati.add(r["id"])
        noti.add(chiave(r))
        aggiungi("cambi", r)
        nuovi.append(r)
    return nuovi


def raccogli_assetti(cur, cartella):
    """Un giro: la prima volta ricostruisce il passato, poi solo le novità."""
    st = cur.setdefault("assetti", {})
    testa = git("rev-parse", "origin/main").strip()
    primo = not st
    adesso, prima = impostazioni(), carica("assetto.json", {})
    if primo:
        ore = {}
        rilegge_sessioni(cartella, ore)
        salva("agente-ore.json", ore)
        righe = cambi_da_git(None, True) + cambi_di_modo() + cambi_da_conf(os.environ.get("FUB_CONF", ""))
        righe += [{**r, "ricostruito": True} for r in cambi_da_sessioni(ore)]
    else:
        ore = carica("agente-ore.json", {})
        righe = cambi_da_git(st["sha"], False) if st["sha"] != testa else []
        righe += cambi_da_sessioni(ore)
        # assetto.json si salva dopo i cambi: se l'ultimo giro si è fermato lì in
        # mezzo, il cambio c'è già e ha un'altra ora.
        ultimi = {}
        for c in sorted(leggi("cambi"), key=lambda c: c["t"]):
            ultimi.update({k: v for k, v in c["voci"].items() if not c.get("ricostruito") and not c.get("mano")})
        mossi = {k: v for k, v in adesso.items() if k in prima and prima[k] != v and ultimi.get(k) != v}
        if mossi:
            righe.append({"t": round(ORA), "testo": "; ".join(f"{k} {prima[k] or 'niente'} → {v or 'niente'}" for k, v in mossi.items()),
                          "voci": mossi})
    nuovi = scrivi(righe)
    salva("assetto.json", adesso)
    st["sha"] = testa
    salva("cursore.json", cur)
    return f"assetti: {sum(not r.get('ritocco') for r in nuovi)} cambi nuovi, {sum(bool(r.get('ritocco')) for r in nuovi)} ritocchi"


# --- leggere i cambi e gli assetti ------------------------------------------------------------

def cambi(tutti=False):
    """I cambi in ordine, col testo della skill non in uso e i ritocchi fuori."""
    out, skill = [], None
    for c in sorted(leggi("cambi"), key=lambda c: c["t"]):
        skill = c["voci"].get("skill", skill)
        voci = {k: v for k, v in c["voci"].items() if not (k.startswith("testo di ") and skill and k != "testo di " + skill)}
        if c.get("ritocco") or not voci:
            if tutti:
                out.append({**c, "ritocco": True, "misure": set()})
            continue
        out.append({**c, "voci": voci, "misure": {m for k in voci for m in ambiti(k)}})
    return out


def assetto(t=None):
    """(da quando, le impostazioni) in vigore all'istante `t`. Il limite degli
    agenti vale solo con fub-orchestrator: fub-coder lavora da solo."""
    t = t or ORA
    st, da = {}, None
    for c in cambi():
        if c["t"] <= t:
            st.update(c["voci"])
            da = c["t"]
    if t >= ORA - 60:
        st.update(carica("assetto.json", {}))
        if "agenti" not in st:
            try:
                st["agenti"] = limite_agenti("origin/main")
            except (RuntimeError, OSError):
                pass
    if st.get("skill") == "fub-coder":
        st["agenti"] = 0
    return da, st


def descrivi(st):
    """L'assetto in una riga: solo ciò che si riconosce, le versioni per ultime."""
    r = [f"{st.get('skill') or 'skill non nota'}", f"al più {st['agenti']} subagenti" if st.get("agenti") else "nessun subagente",
         f"{st.get('FUB_MAX_AREE', '3')} lavori aperti", f"{st.get('modello', 'modello non noto')} {st.get('effort', '')}".strip(),
         f"modo {st.get('modo', 'cluster')} ({st.get('corsie') or 'nessuna corsia'})"]
    r += [f"{k} {st[k]}" for k, (serie, _) in VOCI_ENV.items() if k in st and st[k] != serie and k != "FUB_MAX_AREE"]
    ver = [f"{k.replace('testo di ', '')} {st[k]}" for k in ("ci.yml", "regole", "testo di " + str(st.get("skill")), "strumenti delle PR", "strumenti del cluster")
           if k in st]
    return ", ".join(r) + (f"; versioni: {', '.join(ver)}" if ver else "")


def quando(t):
    return datetime.fromtimestamp(t).strftime("%d/%m %H:%M")


# --- i fatti -----------------------------------------------------------------------------------

def notte(t):
    h = datetime.fromtimestamp(t).hour
    return h >= 23 or h < 7


class Fatti:
    """I fatti di ogni misura: (inizio, fine, strato, valore). Lo strato è ciò che
    deve restare uguale nel confronto: il tipo della PR, la corsia, il ruolo. La
    fine è quando il valore si è saputo; di un fatto ancora aperto è APERTO, come
    il valore."""

    def __init__(self, da):
        self.da = da
        self._f = {}

    def _prepara(self):
        ci = [x for x in leggi("ci", self.da) if x["flusso"] == "CI" and x["evento"] == "pull_request"]
        prs = [p for p in leggi("pr", self.da) if p.get("unita")]
        tipi = defaultdict(list)
        for p in prs:
            if p.get("file") is not None:
                tipi[p["ramo"]].append((p["aperta"] - 3600, p["t"] + 600, tipo_pr(p), p))
        aperte = [{**p, "tipo": tipo_pr(p)} for p in carica("pr-aperte.json", []) if p["aperta"] >= self.da]
        for p in aperte:
            tipi[p["ramo"]].append((p["aperta"] - 3600, APERTO, p["tipo"], p))
        rossi = {(r["sha"], r["job"]) for r in rossi_letti({"da": self.da}) if r["caso"]}
        f = {k: [] for k in MISURE}
        corse = defaultdict(list)
        for x in ci:
            pr = next((y for y in tipi.get(x["ramo"], []) if y[0] <= x["t"] <= y[1]), None)
            if not pr or x.get("durata") is None:
                continue
            corse[pr[3]["n"]].append(x)
            inizio = x["t"] - x["durata"]
            f["annullate"].append((inizio, x["t"], pr[2], float(x["esito"] == "cancelled")))
            if x["esito"] == "success" and x["tentativo"] == 1:
                f["ci"].append((inizio, x["t"], pr[2], x["durata"]))
        for x in carica("ci-aperte.json", []):
            if x["flusso"] == "CI" and x["evento"] == "pull_request" and x["tentativo"] == 1:
                pr = next((y for y in tipi.get(x["ramo"], []) if y[0] <= x["da"] <= y[1]), None)
                if pr:
                    f["ci"].append((x["da"], APERTO, pr[2], APERTO))
                    f["annullate"].append((x["da"], APERTO, pr[2], APERTO))

        def prima_corsa(n, aperta, tipo):
            mie = sorted(corse.get(n, []), key=lambda c: c["t"])
            prima = next((c for c in mie if c["esito"] in ("success", "failure") and c["tentativo"] == 1), None)
            if prima:
                veri = [j for j in prima.get("job") or [] if j.get("e") == "failure" and (prima["sha"], j["n"]) not in rossi]
                f["rossa"].append((aperta, prima["t"], tipo, float(prima["esito"] == "failure" and bool(veri))))
            return mie
        for x in aperte:
            creato = x.get("da") or x["aperta"]
            f["ciclo"].append((creato, APERTO, x["tipo"], APERTO))
            for k in ("aperta", "correzioni", "corse"):
                f[k].append((x["aperta"], APERTO, x["tipo"], APERTO))
            prima_corsa(x["n"], x["aperta"], x["tipo"])
        est = carica("pr-estesi.json", {})
        sf = {x["n"]: x for x in sfuggiti(self.da, ORA, entro=2)}
        for x in lavori(self.da):
            for k in ("ciclo", "correzioni"):
                f[k].append((x["da"] if k == "ciclo" else x["aperta"], x["t"], x["tipo"], x[k]))
            f["aperta"].append((x["aperta"], x["t"], x["tipo"], x["t"] - x["aperta"]))
            mie = prima_corsa(x["n"], x["aperta"], x["tipo"])
            if mie:
                f["corse"].append((x["aperta"], x["t"], x["tipo"], len(mie)))
            if x["n"] in sf and est.get(str(x["n"])):  # senza il commit d'unione non si sa niente
                f["main"].append((x["aperta"], x["t"] + 3 * 3600, x["tipo"], float(bool(sf[x["n"]]["main"]))))
                f["sfuggiti"].append((x["aperta"], x["t"] + 2 * 86400, x["tipo"], float(bool(sf[x["n"]]["corr"]))))
        for x in leggi("cluster", self.da):
            f["fila"].append((x["t"] - x["lavoro"] - x["attesa"], x["t"] - x["lavoro"], x.get("corsia", "pesante"), x["attesa"]))
        for x in subagenti(self.da):
            finito = x["fine"] < ORA - 1800
            f["subagente"].append((x["inizio"], x["fine"] if finito else APERTO, x["ruolo"], x.get("attivo", 0) if finito else APERTO))
            f["token"].append((x["inizio"], x["fine"] if finito else APERTO, x["ruolo"], token(x) if finito else APERTO))
        for h, x in carica("agente-ore.json", {}).get("ore", {}).items():
            if x["chiamate"] >= 10 and int(h) >= self.da:
                f["contesto"].append((int(h), int(h) + 3600, "chi guida", x["riletti"] / x["chiamate"]))
        return f

    def __getitem__(self, misura):
        self._f = self._f or self._prepara()
        return self._f[misura]


# --- il verdetto ------------------------------------------------------------------------------------

CASI = 8          # sotto, non si può dire
CASI_UGUALE = 15  # e per dire «uguale» ne servono di più
# misura: (quanto deve essere grande z, le ore minime di finestra per parte, tolta
# l'attesa; None = nessun verdetto). Casi vicini nel tempo si somigliano, quindi la
# soglia dei libri (2,58) sbaglia molto di più: questi valori vengono dai dati
# veri, con cambi finti a istanti a caso (`telemetria.sh taratura`).
TARATURA = {
    "ciclo": (5.6, 0), "aperta": (6.6, 0), "correzioni": (2.85, 24), "ci": (9.9, 0), "corse": (3.6, 0), "annullate": (4.4, 0),
    "fila": (2.58, None), "subagente": (2.58, None), "token": (2.58, None), "contesto": (8.6, 0),
    "rossa": (3.85, 0), "main": (2.58, 0), "sfuggiti": (2.58, None),
}
MINIMO = {"tempo": 60.0, "conto": 1.0, "token": 1000.0}  # sotto, una percentuale non vuol dire niente
SOGLIA_QUOTA = 0.05  # per una quota, in punti: main rosso dopo il 2% o l'8% delle PR è un'altra cosa
SOGLIA = 0.10     # una differenza più piccola non cambia il lavoro


def prova(prima, dopo, minimo=0.0):
    """Il confronto a parità di strato: (n prima, n dopo, differenza, z). Dentro
    ogni strato si confrontano i ranghi (van Elteren, cioè Wilcoxon a strati, coi
    pari); la differenza è la media delle differenze di mediana (di quota per i
    valori 0/1) degli strati, pesata sui casi. Uno strato con meno di tre casi da
    una parte non entra. `minimo` fa da base alla percentuale quando la mediana di
    prima è quasi zero."""
    a, b = defaultdict(list), defaultdict(list)
    for _, _, s, v in prima:
        a[s].append(v)
    for _, _, s, v in dopo:
        b[s].append(v)
    strati = [s for s in a if len(a[s]) >= 3 and len(b.get(s, [])) >= 3]
    na, nb = sum(len(a[s]) for s in strati), sum(len(b[s]) for s in strati)
    if not strati:
        return 0, 0, None, 0.0
    quota = all(v in (0.0, 1.0) for s in strati for v in a[s] + b[s])
    num = var = diff = pesi = 0.0
    for s in strati:
        x, y = a[s], b[s]
        m, n = len(x), len(y)
        tot = m + n
        conta = Counter(x + y)
        rango, sotto = {}, 0
        for v in sorted(conta):
            rango[v] = sotto + (conta[v] + 1) / 2
            sotto += conta[v]
        w = 1 / (tot + 1)
        num += w * (sum(rango[v] for v in y) - n * (tot + 1) / 2)
        pari = sum(c ** 3 - c for c in conta.values())
        var += w * w * m * n / 12 * ((tot + 1) - pari / (tot * (tot - 1)))
        peso = min(m, n)
        if quota:
            d = sum(y) / n - sum(x) / m
        else:
            mx, my = mediana(x), mediana(y)
            if APERTO in (mx, my):  # più di metà ancora aperti: la mediana non c'è
                return na, nb, None, 0.0
            base = max(mx, minimo)
            d = (my - mx) / base if base else 0.0
        diff += peso * d
        pesi += peso
    return na, nb, diff / pesi, num / var ** 0.5 if var > 0 else 0.0


def verdetto(misura, prima, dopo, altri, durata=None):
    """(parola, perché, differenza). Mai una causa: solo se i numeri sono diversi.
    `durata`: i secondi della finestra più corta delle due."""
    na, nb, d, z = prova(prima, dopo, MINIMO.get(MISURE[misura][3], 0.0))
    soglia, minima = TARATURA[misura]
    if altri:
        return "non si può dire", "altri cambi insieme", d
    if min(na, nb) < CASI:
        return "non si può dire", f"pochi casi confrontabili ({na} e {nb})", d
    if minima is None:
        return "non si può dire", "questa misura non ha ancora abbastanza dati per una soglia sicura", d
    if durata is not None and durata < minima * 3600:
        return "non si può dire", f"serve una finestra di almeno {minuti(minima * 3600)} per parte", d
    if d is None:
        return "non si può dire", "più di metà non è finita in tempo", d
    quota = MISURE[misura][3] == "quota"
    if abs(z) >= soglia and abs(d) >= (SOGLIA_QUOTA if quota else SOGLIA) and (d > 0) == (z > 0):
        buono = (d < 0) == (MISURE[misura][2] == "giù")
        return ("meglio" if buono else "peggio"), "", d
    # Uguale va dimostrato, non è il non aver visto una differenza: per una quota
    # anche l'incertezza (circa 9 volte su 10) deve stare dentro la soglia.
    errore = 0.0
    if quota:
        xs = [f[3] for f in prima + dopo]
        p = sum(xs) / len(xs)
        errore = 1.64 * (p * (1 - p) * (1 / len(prima) + 1 / len(dopo))) ** 0.5
    if abs(d) + errore < SOGLIA and abs(z) < 1.64 and min(na, nb) >= CASI_UGUALE:
        return "uguale", "", d
    return "non si può dire", "la differenza sta dentro la dispersione", d


def osserva(misura, fs, da, a):
    """I fatti cominciati fra `da` e `a`, tutti guardati per lo stesso tempo
    (ATTESA): uno che dopo quel tempo non era finito vale APERTO, anche se poi è
    finito, e chi è cominciato troppo vicino ad `a` non si conta. Così una
    finestra corta non tiene solo i fatti svelti. Di una quota non finita non si
    sa l'esito: resta fuori, allo stesso modo prima e dopo."""
    h = ATTESA[misura] * 3600
    visti = [f if f[1] - f[0] <= h else (f[0], f[1], f[2], APERTO) for f in fs if da <= f[0] <= a - h]
    return [f for f in visti if f[3] != APERTO] if MISURE[misura][3] == "quota" else visti


def finestre(misura, c, tutti, fatti, adesso=None):
    """I fatti prima e dopo il cambio `c`, quelli a cavallo, gli altri cambi
    entrati nella finestra e la durata della più corta delle due, tolta l'attesa.
    Prima si prova la finestra pulita, chiusa ai due cambi vicini che possono
    muovere la stessa misura; se i casi non bastano si allarga a tre giorni per
    parte, e gli altri cambi si nominano."""
    adesso = adesso or ORA
    vicini = [x for x in tutti if misura in x["misure"] and x["id"] != c["id"]]
    # Di un cambio ricostruito col solo giorno non si sa l'ora: va insieme a
    # tutti quelli del suo giorno.
    insieme = [x for x in vicini if abs(x["t"] - c["t"]) <= (43200 if x.get("giorno") or c.get("giorno") else 3600)]
    su, giu = min([c["t"]] + [x["t"] for x in insieme]), max([c["t"]] + [x["t"] for x in insieme])
    lontani = [x for x in vicini if x not in insieme]
    da = max([x["t"] for x in lontani if x["t"] < su] + [su - 14 * 86400])
    a = min([x["t"] for x in lontani if x["t"] > giu] + [giu + 14 * 86400, adesso])
    h, fs = ATTESA[misura] * 3600, fatti[misura]

    def taglia(da, a):
        return osserva(misura, fs, da, su), osserva(misura, fs, giu, a)
    prima, dopo = taglia(da, a)
    na, nb, _, _ = prova(prima, dopo)
    altri = insieme
    if min(na, nb) < CASI:
        da, a = min(da, su - 3 * 86400), max(a, min(giu + 3 * 86400, adesso))
        prima, dopo = taglia(da, a)
        altri = insieme + [x for x in lontani if da < x["t"] < a]
    cavallo = sum(1 for f in fs if max(da, su - h) < f[0] < giu and f[1] > su)
    inizio = max(da, min([f[0] for f in fs], default=da))  # prima dei primi dati non c'è finestra
    return prima, dopo, cavallo, altri, max(0, min(su - inizio, a - giu) - h)


def scrivi_valore(misura, v):
    forma = MISURE[misura][3]
    if v == APERTO:
        return f"oltre {ATTESA[misura]} h" if forma == "tempo" else "non finiti"
    return ("—" if v is None else minuti(v) if forma == "tempo" else mila(v) if forma == "token"
            else f"{v:.0%}" if forma == "quota" else f"{v:.0f}")


def riassunto(misura, fs):
    """Mediana, quartili e casi; per una quota, la quota e i casi."""
    xs = [f[3] for f in fs]
    if not xs:
        return "— (0)"
    if MISURE[misura][3] == "quota":
        return f"{sum(xs) / len(xs):.0%} ({len(xs)})"
    return (f"{scrivi_valore(misura, mediana(xs))} [{scrivi_valore(misura, quantile(xs, .25))}–"
            f"{scrivi_valore(misura, quantile(xs, .75))}] ({len(xs)})")


def confronta(c, tutti, fatti, misure=None):
    """Le righe del confronto di un cambio, una per misura che può muovere."""
    out = []
    for m in misure or [m for m in MISURE if m in c["misure"]]:
        prima, dopo, cavallo, altri, durata = finestre(m, c, tutti, fatti)
        v, perche, d = verdetto(m, prima, dopo, altri, durata)
        out.append({"misura": m, "prima": prima, "dopo": dopo, "cavallo": cavallo, "altri": altri, "verdetto": v, "perche": perche, "diff": d})
    return out


def giudizio(righe):
    """Velocità e qualità insieme, in una frase, o None se non c'è niente da dire."""
    v = {g: Counter(r["verdetto"] for r in righe if MISURE[r["misura"]][1] == g) for g in ("velocità", "qualità")}
    if not v["velocità"]["meglio"]:
        return None
    if v["qualità"]["peggio"]:
        return "Più veloce ma con più difetti: non è un miglioramento."
    if not (v["qualità"]["uguale"] or v["qualità"]["meglio"]):
        return "Più veloce, ma sulla qualità non si può dire: non ancora un miglioramento."
    return "Più veloce senza una qualità peggiore dove si può misurare."


def condizioni(da, a):
    """Le condizioni in cui i lavori di un periodo sono girati, in una riga."""
    ls = lavori(da, a)
    est = carica("pr-estesi.json", {})
    righe = [est[str(x["n"])]["righe"] for x in ls if str(x["n"]) in est]
    corse = [(x["t"] - x["durata"], x["t"]) for x in leggi("ci", da) if x["flusso"] == "CI" and x.get("durata") and x["t"] < a]
    insieme = [sum(1 for s, f in corse if s < t1 and f > t0) for t0, t1 in corse]
    cl = [x for x in leggi("cluster", da) if x["t"] < a]
    carico = [x["carico"] for x in cl if isinstance(x.get("carico"), (int, float))]
    altri = [x["altri"] for x in cl if isinstance(x.get("altri"), (int, float))]
    return (f"{len(ls)} PR ({', '.join(f'{k} {n}' for k, n in Counter(x['tipo'] for x in ls).most_common(4)) or '—'}), "
            f"{mediana(righe) or 0:.0f} righe in mediana, {sum(notte(x['t']) for x in ls)} unite di notte; "
            f"{mediana(insieme) or 0:.0f} corse della CI insieme; carico del cluster "
            + (f"{mediana(carico):.1f}, programmi non nostri {mediana(altri) or 0:.1f} core" if carico else "non misurato"))


def nomi(cs, al_piu=4):
    return "; ".join(f"{quando(x['t'])} {x['testo'][:60]}" for x in cs[:al_piu]) + (f"; e altri {len(cs) - al_piu}" if len(cs) > al_piu else "")


def testo_confronto(c, tutti, fatti, corto=False):
    rs = confronta(c, tutti, fatti)
    out = [f"{quando(c['t'])} [{c['id']}] (senza le condizioni) {c['testo']}" + (f" (#{c['pr']})" if c.get("pr") else "")
           + (" (ricostruito)" if c.get("ricostruito") else ""), "  cambia: " + ", ".join(f"{k} {v}".strip() for k, v in c["voci"].items())]
    for g in ("velocità", "qualità"):
        for r in (r for r in rs if MISURE[r["misura"]][1] == g):
            if corto and r["verdetto"] == "non si può dire":
                continue
            d = r["diff"]
            mostra = "—" if d is None else f"{d * 100:+.0f} punti" if MISURE[r["misura"]][3] == "quota" else f"{d:+.0%}"
            out.append(f"  {g}, {MISURE[r['misura']][0]} ({r['misura']}): prima {riassunto(r['misura'], r['prima'])}, dopo "
                       f"{riassunto(r['misura'], r['dopo'])}, a parità di tipo {mostra} → {r['verdetto']}"
                       + (f" ({r['perche']})" if r["perche"] and not corto else "")
                       + (f"; {r['cavallo']} a cavallo fuori" if r["cavallo"] and not corto else ""))
    muti = sum(r["verdetto"] == "non si può dire" for r in rs)
    if corto and muti:
        out.append(f"  sulle altre {muti} misure non si può dire")
    altri = {x["id"]: x for r in rs for x in r["altri"]}
    if altri and not corto:
        out.append("  altri cambi nella stessa finestra: " + nomi(sorted(altri.values(), key=lambda x: abs(x["t"] - c["t"]))))
    if (g := giudizio(rs)):
        out.append("  " + g)
    return out


# --- i comandi ----------------------------------------------------------------------------------------

USO_CAMBIO = ('uso: telemetria.sh cambio "<che cosa>" [voce=valore]... [--atteso "<misura> giù|su"] [--controllo <giorni>] '
              '[--quando "MM-GG HH:MM"]\n  misure: ' + ", ".join(MISURE))


def leggi_atteso(testo):
    """«ciclo giù» → la misura e il verso; None se non si capisce."""
    p = testo.lower().replace("giu'", "giù").split()
    if len(p) == 2 and p[0] in MISURE and p[1] in ("giù", "giu", "su"):
        return {"misura": p[0], "verso": "su" if p[1] == "su" else "giù"}
    return None


def senza_verdetto(misura):
    """Perché un esperimento su questa misura non avrebbe mai un esito, o None."""
    if TARATURA[misura][1] is not None:
        return None
    return (f"su «{misura}» il confronto oggi non dà verdetti: l'esperimento non si chiuderebbe mai. Una fra "
            + ", ".join(m for m in MISURE if TARATURA[m][1] is not None))


def esperimenti():
    """I cambi con una misura attesa ancora senza esito, col controllo che vale
    adesso (un rinvio lo sposta)."""
    esiti = defaultdict(list)
    for e in leggi("esiti"):
        esiti[e["id"]].append(e)
    out = []
    for c in cambi():
        if not c.get("atteso") or any(e["esito"] in ("tieni", "togli") for e in esiti[c["id"]]):
            continue
        rinvii = [e for e in esiti[c["id"]] if e["esito"] == "rinvia"]
        out.append({**c, "controllo": rinvii[-1]["controllo"] if rinvii else c["controllo"], "rinvii": len(rinvii)})
    return out


def cambio(a):
    """Annota un cambio che nessun file dice. Con --atteso è un esperimento."""
    testo, voci, atteso, giorni, t, i = [], {}, None, 3, ORA, 0
    try:
        while i < len(a):
            if a[i] in ("--atteso", "--controllo", "--quando"):
                if a[i] == "--atteso":
                    atteso = leggi_atteso(a[i + 1])
                    if not atteso:
                        raise ValueError(f"misura attesa non riconosciuta: «{a[i + 1]}»")
                    if (no := senza_verdetto(atteso["misura"])):
                        raise ValueError(no)
                elif a[i] == "--controllo":
                    giorni = int(a[i + 1])
                    if not 1 <= giorni <= 30:
                        raise ValueError("il controllo va da 1 a 30 giorni")
                else:
                    d = datetime.strptime(f"{datetime.fromtimestamp(ORA).year}-{a[i + 1]}", "%Y-%m-%d %H:%M").timestamp()
                    t = d if d <= ORA else datetime.fromtimestamp(d).replace(year=datetime.fromtimestamp(ORA).year - 1).timestamp()
                i += 2
                continue
            if (m := re.match(r"([\w.]+)=(.*)$", a[i])) and testo:
                if m[1] not in VOCI:
                    raise ValueError(f"voce sconosciuta: {m[1]} (ci sono {', '.join(VOCI)})")
                voci[m[1]] = m[2]
            else:
                testo.append(a[i])
            i += 1
        if len(testo) != 1 or not testo[0].strip():
            raise ValueError("serve una frase che dica che cosa cambia")
        if atteso and (e := next((x for x in esperimenti() if x["atteso"]["misura"] == atteso["misura"]), None)):
            raise ValueError(f"su «{atteso['misura']}» c'è già un esperimento aperto, [{e['id']}] {e['testo']}: uno alla volta per misura")
    except (ValueError, IndexError) as e:
        print(f"{e}\n{USO_CAMBIO}", file=sys.stderr)
        return 2
    r = {"t": round(t), "testo": testo[0][:140], "pr": None, "voci": voci or {"detto": testo[0][:60]}, "mano": True}
    if atteso:
        from telemetria_condizioni import agenti_veri  # quel modulo importa questo
        # Si decide prima quanti casi servono, e si annota quanti agenti lavoravano davvero.
        r.update(atteso=atteso, controllo=round(max(t, ORA) + giorni * 86400), casi_minimi=CASI, agenti_veri=agenti_veri(t - 86400, t))
    if not scrivi([r]):
        print("questo cambio è già annotato, non lo riscrivo")
        return 0
    print(f"cambio [{r['id']}] annotato: da qui comincia un assetto nuovo"
          + (f"; atteso {atteso['misura']} {atteso['verso']}, controllo il {quando(r['controllo'])}" if atteso else ""))
    return 0


def comando_confronto(a):
    """`confronto [id | #pr]`: il cambio detto, o l'elenco dei cambi."""
    tutti = cambi()
    if not a:
        for c in cambi(tutti=True)[-30:]:
            print(f"[{c['id']}] {c['testo'][:90]}" + (f" (#{c['pr']})" if c.get("pr") else "") + (" · ritocco" if c.get("ritocco") else "")
                  + (" · ricostruito" if c.get("ricostruito") else ""))
        print("confronto <id o #pr>: i numeri prima e dopo")
        return 0
    k = a[0].lstrip("#")
    c = next((c for c in reversed(tutti) if c["id"] == k or str(c.get("pr")) == k), None)
    if not c:
        print(f"nessun cambio «{a[0]}» (un ritocco non ha confronto): telemetria.sh confronto li elenca")
        return 2
    print("\n".join(testo_confronto(c, tutti, Fatti(c["t"] - 15 * 86400))))
    print(f"  condizioni nei 3 giorni prima: {condizioni(c['t'] - 3 * 86400, c['t'])}")
    print(f"  condizioni nei 3 giorni dopo: {condizioni(c['t'], min(ORA, c['t'] + 3 * 86400))}")
    print("I numeri dicono se il prima e il dopo sono diversi, non perché.")
    return 0


def sezione(da):
    """Le righe del rapporto: l'assetto di adesso, i cambi del periodo, i verdetti."""
    tutti = cambi()
    quando_da, st = assetto()
    r = [f"- Assetto di adesso{f' (dal {quando(quando_da)})' if quando_da else ''}: {descrivi(st)}."]
    nuovi = [c for c in tutti if c["t"] >= da]
    if not nuovi:
        return r + ["- Nessun cambio nel periodo."]
    r.append(f"- Cambi nel periodo, {len(nuovi)}: " + nomi(nuovi[::-1], 5) + ".")
    fatti, detti = Fatti(da - 15 * 86400), 0
    for c in nuovi[::-1][:12]:
        rs = [x for x in confronta(c, tutti, fatti) if x["verdetto"] != "non si può dire"]
        if rs and detti < 3:
            detti += 1
            r.append(f"- Prima e dopo, senza le condizioni, «{c['testo'][:60]}»: " + "; ".join(
                f"{MISURE[x['misura']][0]} {riassunto(x['misura'], x['prima'])} → {riassunto(x['misura'], x['dopo'])}, {x['verdetto']}"
                for x in rs) + ". " + (giudizio(rs) or ""))
    if not detti:
        r[1] += " Prima e dopo non si può ancora dire per nessuno (pochi casi, o altri cambi insieme): fub telemetria confronto <id>."
    return r
