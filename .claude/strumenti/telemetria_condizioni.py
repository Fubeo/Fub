"""telemetria_condizioni.py: in quali condizioni è nato ogni dato, e le sette
domande sul modo di lavorare a cui la telemetria risponde.

Tutto si ricava da sé dai registri di Claude Code: nessuno annota niente. Di
ogni agente (chi guida compreso) si tengono i tratti in condizioni.json: da
quando a quando ha lavorato, quando aspettava, su quale worktree, che cosa ha
scritto, con quale modello, quali prove ha chiesto. Un messaggio dopo una
consegna, o una pausa, apre un tratto nuovo. Le condizioni di un fatto si
calcolano dai tratti sul suo intervallo; ciò che non si sa resta
«sconosciuta», mai zero, e un fatto così sta fuori dai confronti."""
import glob
import json
import os
import re
from collections import Counter, defaultdict
from datetime import datetime

from telemetria_assetti import CASI, assetto, cambi
from telemetria_base import ORA, STATO, carica, iso, leggi, mediana, minuti, salva
from telemetria_difetti import rossi_letti, sfuggiti
from telemetria_lavori import CARTELLA, QUANDO, lavori, mila

PAUSA = 600  # senza una prova o uno strumento in corso, oltre non lavorava
_RAMO = r"((?:feat|fix|chore|docs|test|ci|perf|refactor|foto|build|style)/[\w.-]*\w)"
RAMO = re.compile(r"\bfub (?:nuovo|invia|prova|leggi|allinea|unisci|approva|deb|app-vera)\s+" + _RAMO)
NUOVO = re.compile(r"\bfub nuovo\s+" + _RAMO + r"[ \t]+([\w.-]+)")
PROVA = re.compile(r"\bfub (cl|prova|deb|app-vera|invia)[ \t]+([^\n|;&>]+)")
ASPETTA = re.compile(r"\bfub (?:cl|prova|deb|app-vera|simulatore)\b|\bsleep \d{2,}|\buntil |\btail --pid")
VERSO = re.compile(r"(?<![\d&=-])>{1,2}\s*[\"']?([^\s\"'|;&<>)]+)|\btee (?:-a )?[\"']?([^\s\"'|;&]+)")
SUL_POSTO = re.compile(r"\b(?:sed -i|perl -\w*i|patch )[^\n;|&]*|\bgit\b[^\n;|&]* (?:apply|commit|mv|rm|am)\b[^\n;|&]*")
COPIA = re.compile(r"\b(?:cp|mv) [^\n;|&]*?([^\s;|&\"']+)[\"']?\s*(?=$|[\n;|&])")
PYTHON = re.compile(r"\bopen\(([^\n]*?),\s*(?:mode=)?[\"'][wa]b?[\"']|([^\s;=]+)\.write_(?:text|bytes)\(")
CAMBIA = re.compile(r"\bfub (?:invia|allinea|nuovo)\b")


# --- un registro -------------------------------------------------------------------

def espandi(cmd):
    """Le variabili assegnate nel comando stesso (W=…/worktrees/x) al loro posto."""
    valori = {}
    metti = lambda t: re.sub(r"\$(?:(\w+)|\{(\w+)\})", lambda v: valori.get(v[1] or v[2], v[0]), t)  # noqa: E731
    for m in re.finditer(r"(?:^|[\s;&])([A-Za-z_]\w*)=[\"']?([^\s;\"'&]*/[^\s;\"'&]*)", cmd):
        valori[m[1]] = metti(m[2])
    return metti(cmd)


def variabili(testo):
    """I nomi usati in un'espressione: non le parole nelle stringhe (tranne fra
    le graffe di una f-string) né i pezzi di un percorso."""
    testo = re.sub(r"\bf([\"'])(.*?)\1", lambda m: " ".join(re.findall(r"\{(\w+)", m[2])), testo)
    return set(re.findall(r"(?<![\w/.~$-])[A-Za-z_]\w*", re.sub(r"([\"']).*?\1", " ", testo)))


def bersagli_python(cmd):
    """I file che uno script Python nel comando scrive, non quelli che legge: si
    risale dal nome aperto in scrittura alle sue assegnazioni."""
    vale = defaultdict(str)
    for m in re.finditer(r"(?:^|[;:\s(])(\w+)\s*=(?!=)([^\n;]*)|\bfor (\w+)(?:,\s*\w+)* in ([^\n]*)", cmd):
        vale[m[1] or m[3]] += " " + (m[2] or m[4] or "")
    args = " ".join(re.findall(r"\bpython3? ([^\n<]*)", cmd)[:1]).split()
    argv = lambda t: re.sub(r"\bsys\.argv\[(\d+)?(:?)\]", lambda m: " ".join(args[int(m[1] or 0):][:None if m[2] else 1]), t)  # noqa: E731
    dove = " ".join(re.findall(r"(?:^|[\n;&])\s*cd ([^\s;&]+)", cmd)[-1:])
    for a, b in PYTHON.findall(cmd):
        testo, visti = argv(a.rsplit("open(", 1)[-1] or b), set()
        while (nuovi := variabili(testo) & set(vale) - visti):
            visti |= nuovi
            testo += " " + argv(" ".join(vale[n] for n in nuovi))
        yield testo if re.search(r"[\"' ]/|worktrees/", testo) else f"{dove} {testo}"


def scritto(nome, ing):
    """(worktree in cui scrive o None, righe): con gli strumenti dei file o coi
    comandi della shell, che si riconoscono dal bersaglio."""
    if nome in ("Edit", "Write", "NotebookEdit"):
        m = CARTELLA.search(str(ing.get("file_path") or ing.get("notebook_path") or ""))
        testi = [str(ing.get(k) or "") for k in ("old_string", "new_string", "content", "new_source")]
        return (m[1] if m else None), max(t.count("\n") + 1 if t else 0 for t in testi)
    if nome != "Bash":
        return None, 0
    cmd = espandi(str(ing.get("command") or ""))
    bersagli = [a or b for a, b in VERSO.findall(cmd)] + SUL_POSTO.findall(cmd) + COPIA.findall(cmd)
    if "python" in cmd or ".py" in cmd:
        bersagli += bersagli_python(cmd)
    m = next((m for m in map(CARTELLA.search, bersagli) if m), None)
    return (m[1], cmd.count("\n") + 1) if m else (None, 0)


def nominati(ing):
    """I worktree che un comando nomina, per percorso o per ramo."""
    testo = espandi(" ".join(str(ing[k]) for k in ("command", "file_path", "path", "prompt", "message") if ing.get(k)))
    return set(CARTELLA.findall(testo)) | {b.rsplit("/", 1)[-1] for b in RAMO.findall(testo)}


def chieste(cmd):
    """Le prove del cluster che un comando chiede: (nome, se è solo l'inizio del
    nome, se parte da sé dopo un invio). Il nome con una variabile non si sa."""
    for tipo, resto in PROVA.findall(espandi(cmd)):
        p = resto.split()
        while tipo == "cl" and p and p[0].startswith("--"):
            p = p[2:] if p[0] in ("--max", "--con") else p[1:]
        if p and not p[0].startswith("-"):
            nome = {"cl": p[0], "deb": "deb", "app-vera": "app-vera"}.get(tipo, f"prova-{p[0].replace('/', '_')}-")
            yield (None if "$" in nome else nome.strip("\"'")), tipo != "cl", tipo == "invia"


def genere(d):
    """Che cos'è una riga: assistente, esito, messaggio (di chi guida a un
    agente), avviso (una prova o un agente che ha finito), umano, o None."""
    if d.get("type") == "assistant":
        return "assistente"
    if d.get("type") != "user" or d.get("isCompactSummary"):
        return None
    c = (d.get("message") or {}).get("content")
    if isinstance(c, list) and any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
        return "esito"
    da = (d.get("origin") or {}).get("kind")
    if da:
        return "messaggio" if da == "coordinator" else "avviso"
    return None if d.get("isMeta") or d.get("interruptedBySystem") else "umano"


def tratto_nuovo(r, t, correzione=False, lavoro=None):
    r["consegnato"] = r["riposo"] = False
    r["tratti"].append({"da": t, "a": t, "nomi": {lavoro: 1} if lavoro else {}, "scritture": 0, "righe": 0, "token": [0, 0, 0, 0],
                        "chiamate": 0, "attese": [], "prove": [], "domande": 0, "correzione": correzione, "muto": False,
                        "modello": r.get("modello"), "effort": r.get("effort")})
    return r["tratti"][-1]


def scorri_tempo(r, t, g):
    """Il tempo dalla riga di prima: lavoro, attesa o pausa. Dà il tratto a cui
    appartiene la riga nuova."""
    x = r["tratti"][-1] if r["tratti"] else tratto_nuovo(r, t)
    prima, r["t"] = r.get("t"), max(t or 0, r.get("t") or 0) or None
    d = t - prima if t and prima else 0
    attesa = fermo = False
    if r["sospesi"] and g in ("esito", "assistente"):
        attesa = "prova" in r["sospesi"].values()
    elif r["riposo"]:
        attesa = g == "avviso" and not r["consegnato"]
        fermo = not attesa
    else:
        fermo = d > PAUSA
    dopo = g == "messaggio" and r["riposo"]
    if (fermo and d > PAUSA) or dopo:
        x["muto"] = dopo and not r["consegnato"]
        return tratto_nuovo(r, t, correzione=dopo and r["consegnato"])
    if t:
        x["da"] = x["da"] or t
        x["a"] = max(x["a"] or 0, t)
        if attesa and d > 0:
            x["attese"].append([prima, t])
    return x


def conta_uso(r, x, msg):
    """I token di una risposta, che occupa più righe con lo stesso id: una volta."""
    u = msg.get("usage") or {}
    nuovo = [u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "output_tokens")]
    if not msg.get("id") or msg["id"] != r.get("ultimo"):
        r["ultimo"], r["uso"] = msg.get("id"), [0, 0, 0, 0]
        x["chiamate"] += 1
    x["token"] = [k + max(0, b - a) for k, a, b in zip(x["token"], r["uso"], nuovo)]
    r["uso"] = [max(a, b) for a, b in zip(r["uso"], nuovo)]


def usa(r, x, b, t, cartelle):
    """Uno strumento usato: dove scrive, quale lavoro nomina, quali prove chiede."""
    nome, ing = b.get("name"), b.get("input") if isinstance(b.get("input"), dict) else {}
    cmd = str(ing.get("command") or "") if nome == "Bash" else ""
    dove, righe = scritto(nome, ing)
    nomi = {dove} if dove else nominati(ing)
    cartelle.update({c: ramo for ramo, c in NUOVO.findall(cmd)})
    # Chi guida passa da un lavoro all'altro: ogni lavoro è un tratto suo.
    if r["guida"] and len(nomi) == 1 and x["nomi"] and not nomi & set(x["nomi"]):
        x = tratto_nuovo(r, t, lavoro=next(iter(nomi)))
    elif len(nomi) == 1:
        n = next(iter(nomi))
        x["nomi"][n] = x["nomi"].get(n, 0) + (5 if dove else 1)
    if dove:
        x["scritture"] += 1
        x["righe"] += righe
    altrove = [p for p in (a or b for a, b in VERSO.findall(cmd)) if not re.search(r"^/dev/|\.(log|out|txt)$", p)]
    if dove or altrove or nome in ("Edit", "Write") or CAMBIA.search(cmd):
        r["viste"] = []  # qualcosa è cambiato: la prossima prova non è una ripetizione
    for che, inizio, auto in chieste(cmd):
        chiave = re.sub(r"[-_]?\d*$", "", che or "")  # foglio-3 ripete foglio-2
        x["prove"].append({"t": t, "nome": che, "inizio": inizio, "auto": auto, "uguale": bool(che) and not auto and chiave in r["viste"]})
        r["viste"].append(chiave)
    if nome == "SendMessage" and not r["guida"]:
        x["domande"] += 1
    r["riposo"] = r["consegnato"] = nome == "SubagentHandback"
    if b.get("id") and not r["consegnato"]:
        r["sospesi"][b["id"]] = "prova" if (ASPETTA.search(cmd) and not ing.get("run_in_background")) or nome == "TaskOutput" else "altro"
    return x


def leggi_registro(percorso, r, cartelle):
    """Porta avanti `r` con le righe nuove; una riga a metà aspetta il resto."""
    with open(percorso, "rb") as f:
        f.seek(r["pos"])
        for riga in iter(f.readline, b""):
            if not riga.endswith(b"\n"):
                break
            r["pos"] += len(riga)
            if b'"type":"api-' in riga[:200] or not (b'"type":"user"' in riga or b'"type":"assistant"' in riga):
                continue
            try:
                d = json.loads(riga)
            except ValueError:
                continue
            g = genere(d) if isinstance(d, dict) else None
            if not g:
                continue
            x = scorri_tempo(r, iso(d.get("timestamp")), g)
            msg = d.get("message") or {}
            blocchi = [b for b in msg["content"] if isinstance(b, dict)] if isinstance(msg.get("content"), list) else []
            if g != "assistente":
                for b in blocchi:
                    r["sospesi"].pop(b.get("tool_use_id"), None)
                if g != "esito":
                    r["sospesi"], r["riposo"], r["consegnato"] = {}, False, False
                    if not x["nomi"] and not x["chiamate"]:
                        testo = msg["content"] if isinstance(msg.get("content"), str) else " ".join(str(b.get("text", "")) for b in blocchi)
                        if (m := CARTELLA.search(testo)):
                            x["nomi"][m[1]] = 1
                continue
            if str(msg.get("model", "")).startswith("claude"):
                r["modello"] = msg["model"]
            r["effort"] = d.get("effort") or r.get("effort")
            x["modello"], x["effort"] = r.get("modello"), r.get("effort")
            conta_uso(r, x, msg)
            usati = [b for b in blocchi if b.get("type") == "tool_use"]
            for b in usati:
                x = usa(r, x, b, iso(d.get("timestamp")), cartelle)
            if not usati and msg.get("stop_reason") == "end_turn":
                r["riposo"] = True


def raccogli(cartella):
    """I registri cresciuti dall'ultima volta. La prima si parte da mezzanotte:
    ciò che c'era prima resta «senza condizioni»."""
    st = carica("condizioni.json", None) or {
        "dal": datetime.fromtimestamp(ORA).replace(hour=0, minute=0, second=0, microsecond=0).timestamp(),
        "registri": {}, "cartelle": {}, "giri": []}
    letti = byte = 0
    for p in glob.glob(os.path.join(cartella, "*.jsonl")) + glob.glob(os.path.join(cartella, "*", "subagents", "agent-*.jsonl")):
        guida = os.path.basename(os.path.dirname(p)) != "subagents"
        k = os.path.basename(p)[:-6] if guida else os.path.basename(p)[6:-6]
        r = st["registri"].get(k)
        try:
            s = os.stat(p)
        except OSError:
            continue
        if s.st_size == (r or {}).get("pos") or (not r and s.st_mtime < st["dal"]):
            continue
        if not r or s.st_size < r["pos"]:
            r = {"pos": 0, "guida": guida, "sessione": k if guida else os.path.basename(os.path.dirname(os.path.dirname(p))),
                 "sospesi": {}, "riposo": False, "consegnato": False, "viste": [], "tratti": []}
        prima = r["pos"]
        leggi_registro(p, r, st["cartelle"])
        r["tratti"] = [x for x in r["tratti"][:-1] if (x["a"] or ORA) >= max(st["dal"], ORA - 60 * 86400)] + r["tratti"][-1:]
        st["registri"][k] = r
        letti, byte = letti + 1, byte + r["pos"] - prima
    st["registri"] = {k: r for k, r in st["registri"].items() if (r.get("t") or ORA) > ORA - 60 * 86400}
    st["fino"] = ORA
    salva("condizioni.json", st)
    quota, n = completezza(max(st["dal"], ORA - 86400))
    st["giri"] = (st["giri"] + [{"t": round(ORA), "quota": quota, "n": n}])[-48:]
    salva("condizioni.json", st)
    if (testo := avviso(st["giri"])):
        avvisa(testo)
    return f"condizioni: {letti} registri, {byte / 1e6:.0f} MB nuovi, complete per {'—' if quota is None else f'{quota:.0%}'} di {n} fatti"


# --- la raccolta si controlla da sé ------------------------------------------------------

def avviso(giri):
    """Che cosa non va nella raccolta, o None: ferma da ore, o la quota di fatti
    con le condizioni complete scesa contro la sua mediana."""
    if len(giri) > 1 and giri[-1]["t"] - giri[-2]["t"] > 6 * 3600:
        return f"la raccolta delle condizioni è rimasta ferma {minuti(giri[-1]['t'] - giri[-2]['t'])}"
    prima = [g["quota"] for g in giri[:-1] if g["n"] >= 20]
    if len(prima) >= 5 and giri[-1]["n"] >= 20 and giri[-1]["quota"] < mediana(prima) - 0.15:
        return f"i fatti con le condizioni complete sono scesi: la quota è scesa al {giri[-1]['quota']:.0%} (di solito {mediana(prima):.0%})"
    return None


def avvisa(testo):
    """Nella casella, al più una volta al giorno."""
    if ORA - carica("condizioni-avviso.json", {"t": 0})["t"] < 86400:
        return
    salva("condizioni-avviso.json", {"t": ORA})
    segno = datetime.fromtimestamp(ORA).strftime("%m-%d %H:%M")
    with open(os.path.join(STATO, "casella"), "a") as c:
        c.write(f"{segno} telemetria, condizioni: {testo}\n--\n")
    with open(os.path.join(STATO, "eventi.log"), "a") as ev:
        ev.write(f"{segno} DA VEDERE telemetria, condizioni: {testo}\n")


def raccogli_e_avvisa(cartella):
    try:
        return raccogli(cartella)
    except Exception as e:
        avvisa(f"raccolta caduta ({str(e)[:100]})")
        raise


# --- i tratti e le condizioni di un intervallo ------------------------------------------------

def tratti():
    """Tutti i tratti, col lavoro e il ruolo dal comportamento: scrive chi ha
    scritto nel worktree; di chi legge soltanto, rilegge chi guarda un lavoro
    già scritto da un altro, gli altri cercano."""
    st = carica("condizioni.json", {"registri": {}})
    out = [{**x, "agente": k, "guida": r["guida"], "sessione": r["sessione"],
            "lavoro": max(x["nomi"], key=x["nomi"].get) if x["nomi"] else None}
           for k, r in st["registri"].items() for x in r["tratti"] if x["chiamate"]]
    scritti = [x for x in out if x["scritture"] and x["da"]]
    autori, prima = {(x["agente"], x["lavoro"]) for x in out if x["scritture"]}, {}
    for x in out:
        altri = any(y["lavoro"] == x["lavoro"] and y["agente"] != x["agente"] and y["da"] < (x["da"] or 0) for y in scritti)
        x["ruolo"] = "guida" if x["guida"] else "scrive" if (x["agente"], x["lavoro"]) in autori else "rilegge" if x["lavoro"] and altri else "cerca"
        # Una correzione è un messaggio dopo la consegna seguito da scritture
        # sullo stesso lavoro: su un altro è un incarico nuovo.
        x["correzione"] = bool(x["correzione"] and x["scritture"] and prima.get(x["agente"], x["lavoro"]) == x["lavoro"])
        prima[x["agente"]] = x["lavoro"]
    return out


def sovrapposti(a, b, da, fine):
    return max(0, min(b, fine) - max(a, da))


def media(intervalli, da, a):
    return sum(sovrapposti(x, y, da, a) for x, y in intervalli) / max(a - da, 1)


def coperto(da, a):
    st = carica("condizioni.json", {})
    return bool(st and st["dal"] <= da and a <= st.get("fino", 0))


def scheda(da, a, ts=None, certo=True):
    """{voce: {"v": valore, "s": misurata|ricostruita|sconosciuta}} fra `da` e
    `a`: medie sull'intervallo, non una fotografia. Prima dell'inizio della
    raccolta, o dopo l'ultima, non si sa."""
    noto = coperto(da, a)
    ts = [x for x in (tratti() if ts is None else ts) if x["da"]]
    s = "sconosciuta" if not noto else "misurata" if certo else "ricostruita"
    aspettano = media([i for x in ts for i in x["attese"]], da, a)
    attivi = media([(x["da"], x["a"]) for x in ts], da, a)
    cl = [x for x in leggi("cluster", da) if x["t"] - x["lavoro"] < a]
    ci = [x for x in leggi("ci", da) if x["flusso"] == "CI" and x["t"] - (x.get("durata") or 0) < a]
    modi = {x["modo"] for x in cl if x.get("modo")}
    metodo = [c["id"] for c in cambi() if not c.get("mano") and c["t"] <= a]
    voci = {"attivi": attivi, "lavorano": attivi - aspettano, "aspettano": aspettano,
            "prove": media([(x["t"] - x["lavoro"], x["t"]) for x in cl], da, a),
            "ci": media([(x["t"] - (x.get("durata") or 0), x["t"]) for x in ci], da, a)}
    out = {k: {"v": round(v, 2) if noto else None, "s": s} for k, v in voci.items()}
    if modi:
        out["macchina"] = {"v": "+".join(sorted(modi)), "s": "misurata"}
    else:
        modo = assetto(a)[1].get("modo")
        out["macchina"] = {"v": modo, "s": "ricostruita" if modo else "sconosciuta"}
    out["metodo"] = {"v": metodo[-1] if metodo else None, "s": "ricostruita" if metodo else "sconosciuta"}
    return out


def fascia(attivi):
    """Quanti agenti attivi in media, chi guida compreso, in quattro fasce."""
    return None if attivi is None else "fino a 1" if attivi < 1.5 else "2" if attivi < 2.5 else "3" if attivi < 3.5 else "4 o più"


def prove(da=0.0, ts=None):
    """Le prove del cluster con chi le ha chieste: l'agente che poco prima ha
    dato il comando con quel nome, nella sessione che cl.sh ha scritto."""
    chiesti = sorted(((p, x) for x in (tratti() if ts is None else ts) for p in x["prove"] if p["t"] and p["nome"]), key=lambda c: -c[0]["t"])
    out = []
    for c in leggi("cluster", da):
        inizio = c["t"] - c["lavoro"] - c["attesa"]
        x = next((x for p, x in chiesti if inizio - 7200 < p["t"] <= inizio + 5 and c.get("sessione", x["sessione"]) == x["sessione"]
                  and (c["nome"].startswith(p["nome"]) if p["inizio"] else c["nome"] == p["nome"])), None)
        out.append({**c, "inizio": inizio, "agente": x["agente"] if x else "macchina" if c.get("sessione") == "nessuna" else None})
    return out


def lavori_misurati(da, ts=None):
    """Le PR unite, ognuna coi suoi tratti e le condizioni in cui è nata."""
    ts = tratti() if ts is None else ts
    cartelle = carica("condizioni.json", {}).get("cartelle", {})
    sf = {x["n"]: bool(x["corr"] or x["main"]) for x in sfuggiti(da, ORA - 2 * 86400)}
    out = []
    for w in lavori(da):
        coda = w["ramo"].rsplit("/", 1)[-1]
        miei = [x for x in ts if x["da"] and x["lavoro"] and cartelle.get(x["lavoro"], w["ramo"] if x["lavoro"] == coda else None) == w["ramo"]
                and x["da"] <= w["t"] and x["a"] >= w["da"] - PAUSA]
        scrive = sorted((x for x in miei if x["scritture"]), key=lambda x: x["da"])
        rilegge = [x for x in miei if x["ruolo"] == "rilegge"]
        prima = min((x["a"] for x in rilegge), default=None)
        c = scheda(w["da"], w["t"], ts, w["certo"])
        out.append({**w, "agenti": None, "tratti": miei, "giri": sum(x["correzione"] for x in miei), "riletture": len(rilegge),
                    "chi": None if not scrive else "da solo" if all(x["guida"] for x in scrive) else "con subagenti",
                    "token": sum(sum(x["token"]) for x in miei), "righe_dopo": sum(x["righe"] for x in scrive if prima and x["da"] >= prima),
                    "sfuggito": sf.get(w["n"]), "condizioni": c, "fascia": fascia(c["attivi"]["v"])})
    return out


def strato(w):
    """I lavori che si somigliano: tipo, grandezza, agenti attivi. Senza una
    delle tre non si confronta con niente."""
    s = (w["tipo"], w["grande"], w["fascia"])
    return s if all(s) else None


def completezza(da):
    """(quota, casi) dei fatti con tutte le condizioni note: lavori, prove del
    cluster, tratti dei subagenti."""
    ts = tratti()
    bene = [bool(strato(w) and w["chi"]) for w in lavori_misurati(da, ts)]
    bene += [bool(c["agente"] and coperto(c["inizio"], c["t"])) for c in prove(da, ts)]
    bene += [bool(x["da"] and x["lavoro"] and x["modello"] and x["effort"]) for x in ts if not x["guida"] and (x["a"] or ORA) >= da]
    return (sum(bene) / len(bene) if bene else None), len(bene)


# --- le sette domande ----------------------------------------------------------------------

def confronto(fatti, scrivi=minuti):
    """Le mediane dei gruppi `g` dentro lo strato `s` coi più casi, o perché non
    si può. Numeri, non verdetti: non dicono la causa."""
    per = defaultdict(lambda: defaultdict(list))
    for f in fatti:
        if f["s"] and f["g"] and f["v"] is not None:
            per[f["s"]][f["g"]].append(f["v"])
    if len({f["g"] for f in fatti if f["g"]}) < 2:
        return "non confrontabile: un gruppo solo"
    if not per:
        return "non confrontabile: condizioni sconosciute"
    pari = {s: sorted((len(v) for v in g.values()), reverse=True)[1] for s, g in per.items() if len(g) > 1}
    if not pari:
        return "non confrontabile: i gruppi non hanno casi simili"
    s = max(pari, key=pari.get)
    if pari[s] < CASI:
        return f"non confrontabile: fra casi simili ({', '.join(s)}) al più {pari[s]} per gruppo, ne servono {CASI}"
    return f"fra simili ({', '.join(s)}): " + ", ".join(
        f"{g} {scrivi(mediana(v))} su {len(v)}" for g, v in sorted(per[s].items()) if len(v) >= CASI)


def agenti_veri(da, a):
    """La media misurata degli agenti attivi fra `da` e `a`, o None."""
    return scheda(da, a)["attivi"]["v"]


# I job della CI che una prova prima dell'invio può rifare: Windows, foto e
# catena delle dipendenze no.
LOCALI = re.compile(r"^(client|test del client|fmt|build \+ test \(ubuntu|invarianti|documentazione|motori|contrasto|conformità|banchi)")


def domande(da):
    """Una riga per domanda, coi casi simili che ci sono dietro."""
    ts, st = tratti(), carica("condizioni.json", None)
    if not st:
        return ["- Condizioni: ancora nessuna raccolta."]
    da, a = max(da, st["dal"]), st["fino"]
    ws = [w for w in lavori_misurati(da, ts) if w["condizioni"]["attivi"]["v"] is not None]
    ts = [x for x in ts if x["da"] and x["a"] >= da]
    ps = prove(da, ts)
    med = lambda xs, f=str: "—" if mediana(xs) is None else f(mediana(xs))  # noqa: E731

    # 1. Quanti agenti insieme.
    ora = scheda(da, a, ts)
    ore, finiti = Counter(), Counter(w["fascia"] for w in ws)
    for i in range(int((a - da) // PAUSA)):
        x, y = da + i * PAUSA, da + (i + 1) * PAUSA
        ore[fascia(media([(t["da"], t["a"]) for t in ts], x, y))] += PAUSA
    code = [{"g": fascia(media([(t["da"], t["a"]) for t in ts], c["inizio"], c["inizio"] + max(60, c["attesa"]))), "v": c["attesa"], "s": (c["corsia"],)}
            for c in ps if c["inizio"] >= da]
    r = [f"1. Quanti agenti insieme, chi guida compreso: attivi in media {ora['attivi']['v']:.1f}, di cui {ora['aspettano']['v']:.1f} in attesa; "
         + "; ".join(f"{g} per {minuti(ore[g])}, lavori finiti {finiti[g]}" for g in ("fino a 1", "2", "3", "4 o più") if ore[g])
         + f". Fila per prova, {len(code)} prove: {confronto(code)}."]

    # 2. Da solo o con subagenti.
    chi = Counter(w["chi"] or "non si sa" for w in ws)
    noti = [w for w in ws if w["sfuggito"] is not None]
    f = lambda k: [{"g": w["chi"], "v": w[k], "s": strato(w)} for w in ws]  # noqa: E731
    r.append(f"2. Da solo o con subagenti, {len(ws)} lavori ({', '.join(f'{k} {n}' for k, n in chi.items()) or 'nessuno'}): dall'inizio all'unione "
             f"{confronto(f('ciclo'))}; token {confronto(f('token'), mila)}; difetti dopo l'unione "
             + (f"in {sum(w['sfuggito'] for w in noti)} dei {len(noti)} lavori uniti da due giorni." if noti else "non ancora: servono due giorni."))

    # 3. Modello ed effort per ruolo.
    di = {id(x): w for w in ws for x in w["tratti"]}
    sub = [x for x in ts if not x["guida"]]
    fatti, voci = [], []
    for ruolo in ("scrive", "rilegge", "cerca"):
        per = defaultdict(list)
        for x in (x for x in sub if x["ruolo"] == ruolo):
            chiave = f"{(x['modello'] or 'modello ignoto').replace('claude-', '')} {x['effort'] or ''}".strip()
            per[chiave].append(x)
            w = di.get(id(x))
            fatti.append({"g": chiave, "v": sum(x["token"]), "s": (ruolo, *strato(w)) if w and strato(w) else None})
        voci += [f"{ruolo} con {k} {mila(mediana([sum(x['token']) for x in v]))} token a tratto su {len(v)}"
                 + (f", {sum(x['correzione'] for x in v)} di correzione" if ruolo == "scrive" else "") for k, v in per.items()]
    r.append(f"3. Modello ed effort per ruolo: {'; '.join(voci) or 'nessun subagente'}. {confronto(fatti, mila).capitalize()}.")

    # 4. L'incarico.
    scrive = [x for x in sub if x["ruolo"] == "scrive"]
    giri = Counter(x["lavoro"] for x in scrive if x["correzione"])
    scritti = {x["lavoro"] for x in scrive}
    r.append(f"4. L'incarico, {len(scritti)} lavori scritti da subagenti: {len(scritti - set(giri))} senza correzioni, "
             f"giri di correzione in mediana {med([giri[k] for k in scritti], lambda v: f'{v:g}')} (al più {max(giri.values(), default=0)}); "
             f"turni finiti senza consegna {sum(x['muto'] for x in scrive)}, messaggi tornati indietro {sum(x['domande'] for x in scrive)}.")

    # 5. La rilettura separata: le righe scritte dopo, fino alla rilettura seguente.
    ri = sorted((x for x in sub if x["ruolo"] == "rilegge"), key=lambda x: x["a"])
    dopo = []
    for i, x in enumerate(ri):
        fine = next((y["a"] for y in ri[i + 1:] if y["lavoro"] == x["lavoro"]), a)
        dopo.append(sum(y["righe"] for y in ts if y["lavoro"] == x["lavoro"] and y["scritture"] and x["a"] <= y["da"] < fine))
    r.append(f"5. La rilettura separata, {len(ri)}: {med([sum(x['token']) for x in ri], mila)} token l'una, poi al più {med(dopo, lambda v: f'{v:.0f}')} righe riscritte in "
             f"mediana (gli script contano anche il testo di prima), nessuna dopo {sum(not n for n in dopo)} (un indizio, non il numero dei difetti).")

    # 6. Le prove prima dell'invio.
    rossi = {(x["sha"], x["job"]): x for x in rossi_letti({"da": da}) if x["evento"] == "pull_request" and not x["caso"] and not x["nota"]}
    qui = [x for x in rossi.values() if LOCALI.match(x["job"])]
    mie = [p for x in ts for p in x["prove"] if p["t"] and p["t"] >= da and not p["auto"]]
    r.append(f"6. Le prove prima dell'invio: {len(rossi)} job rossi sulle PR, {len(qui)} di un genere che si prova anche prima"
             + (f" ({', '.join(f'{k} {n}' for k, n in Counter(x['job'] for x in qui).most_common(3))})" if qui else "")
             + f"; {sum(p['uguale'] for p in mie)} prove su {len(mie)} richieste ripetute dallo stesso agente senza cambiamenti in mezzo.")

    # 7. Tempo e contesto. La pausa è fra due tratti di un agente sullo stesso lavoro.
    voci = []
    for ruolo in ("guida", "scrive", "rilegge", "cerca"):
        xs = [x for x in ts if x["ruolo"] == ruolo]
        if not xs:
            continue
        tot, att = sum(x["a"] - x["da"] for x in xs), sum(q - p for x in xs for p, q in x["attese"])
        per = defaultdict(list)
        for x in xs:
            per[x["agente"], x["lavoro"]].append(x)
        ferma = 0 if ruolo == "guida" else sum(max(0, y["da"] - x["a"]) for v in per.values() for x, y in zip(sorted(v, key=lambda x: x["da"]), sorted(v, key=lambda x: x["da"])[1:]))
        voci.append(f"{ruolo} {minuti(tot)}, in attesa {att / max(tot, 1):.0%}" + (f", ferma fra due tratti {minuti(ferma)}" if ferma else "")
                    + f", {mila(sum(x['token'][1] for x in xs) / max(sum(x['chiamate'] for x in xs), 1))} token riletti a chiamata")
    r.append(f"7. Tempo e contesto, {len({x['agente'] for x in ts})} agenti: {'; '.join(voci) or 'nessuno'}.")
    quota, n = completezza(da)
    return r + [f"Dal {datetime.fromtimestamp(da):%d/%m %H:%M}; condizioni complete per {'—' if quota is None else f'{quota:.0%}'} di {n} fatti. Non raccolti, "
                "perché nessuna fonte li dice da sé: Antigravity acceso, i difetti trovati da una rilettura e quali con dati a rischio."]
