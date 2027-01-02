"""telemetria_difetti.py: i rossi e i difetti. Quali rossi cadono a caso, quali
PR hanno lasciato passare un difetto (main rosso dopo l'unione, o una
correzione che ripara righe loro) e quali difetti si sono trovati prima
dell'invio (`telemetria.sh difetto`)."""
import os
import re
import sys
from collections import Counter, defaultdict

from telemetria_base import ORA, aggiungi, carica, git, leggi, leggi_pr, salva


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


# Una correzione ripara una PR quando toglie o cambia righe che quella PR ha
# scritto: lo dice `git blame` sul commit prima della correzione. Una riga
# senza almeno una parola (una graffa, un vuoto) non dice niente.
# Una correzione grande sfiora tante PR: conta solo chi ha scritto almeno un
# decimo delle righe che ripara.
PARTE = 0.1
PAROLA = re.compile(r"\w{3}")
ORLO = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")


def righe_toccate(diff):
    """{file: ([righe tolte], [(sopra, sotto) delle sole aggiunte])} di un
    `git diff -U0`, coi numeri di riga del file di prima."""
    out, file, riga = {}, None, 0
    for r in diff.splitlines():
        m = ORLO.match(r)
        if m and file:
            riga, tolte = int(m[1]), int(m[2] or 1)
            if tolte == 0 and riga > 0:
                out[file][1].append((riga, riga + 1))
        elif r.startswith("--- "):
            file = r[6:] if r.startswith("--- a/") else None
            if file:
                out[file] = ([], [])
        elif r.startswith("-") and file:
            if PAROLA.search(r[1:]):
                out[file][0].append(riga)
            riga += 1
    return out


def autori(prima, file, righe):
    """{riga: commit che l'ha scritta} di un file com'era a `prima`."""
    if not righe:
        return {}
    pezzi = [x for r in sorted(set(righe)) for x in ("-L", f"{r},{r}")]
    out = {}
    for r in git("blame", "-s", "-l", "--root", *pezzi, prima, "--", file).splitlines():
        m = re.match(r"\^?([0-9a-f]{39,40})\s.*?(\d+)\)", r)
        if m:
            out[int(m[2])] = m[1][:39]
    return out


def ripara(merge):
    """{commit: righe} scritte da altri che l'unione `merge` ha tolto o cambiato,
    più le aggiunte infilate fra due righe dello stesso commit."""
    conta = Counter()
    for file, (tolte, infilate) in righe_toccate(git("diff", "-U0", "--no-renames", f"{merge}^1", merge)).items():
        if GENERICI.search(file):
            continue
        chi = {}
        if tolte:
            chi = autori(f"{merge}^1", file, tolte)
            conta.update(chi[r] for r in tolte if r in chi)
        if infilate:
            n = git("show", f"{merge}^1:{file}").count("\n")
            buone = [(a, b) for a, b in infilate if b <= n]
            chi = autori(f"{merge}^1", file, [r for ab in buone for r in ab])
            conta.update(chi[a] for a, b in buone if a in chi and chi[a] == chi.get(b))
    return dict(conta)


def raccogli_riparazioni(cur, al_piu=30):
    """Per ogni PR di correzione unita, le PR di cui ripara le righe: una volta
    sola per correzione, poche per giro, in riparazioni.json."""
    noti = carica("riparazioni.json", {})
    prs = [p for p in leggi_pr(ORA - 30 * 86400) if p.get("unita") and p.get("merge")]
    da_fare = [p for p in prs if re.match(r"(fix|revert)", p["titolo"], re.I) and str(p["n"]) not in noti]
    if not da_fare:
        return "riparazioni: niente di nuovo"
    di = {}
    for p in prs:
        try:
            for c in git("rev-list", f'{p["merge"]}^1..{p["merge"]}').split():
                di[c[:39]] = p["n"]
        except RuntimeError:
            pass  # un'unione che questo repo non ha ancora
    fatte = 0
    for p in sorted(da_fare, key=lambda p: -p["t"])[:al_piu]:
        try:
            conta = Counter()
            for c, n in ripara(p["merge"]).items():
                if di.get(c) not in (None, p["n"]):
                    conta[str(di[c])] += n
            noti[str(p["n"])] = dict(conta)
            fatte += 1
        except (RuntimeError, OSError) as e:
            if p["t"] < ORA - 86400:
                noti[str(p["n"])] = {"errore": str(e)[:80]}
    salva("riparazioni.json", noti)
    return f"riparazioni: {fatte} correzioni lette, {max(0, len(da_fare) - al_piu)} da leggere"


def sfuggiti(da, a, rossi=None, entro=7):
    """Le PR unite in [da, a) di cui si sanno i file, coi difetti sfuggiti:
    main rosso non a caso alla corsa che prova la loro unione (a parte, in
    `main_caso`, quello verde alla corsa dopo, probabilmente a caso, o fatto
    solo di prove che instabili.txt conosce già); in `corr`
    le PR di correzione (fix, revert) unite entro `entro` giorni che riparano
    righe scritte da questa PR (`ripara`); in `vicine` quelle che ritoccano gli
    stessi file non generici e basta, che di solito riguardano altro."""
    prs = [p for p in leggi_pr(da - 86400) if p.get("unita") and p.get("file") is not None]
    unite = [p for p in prs if da <= p["t"] < a]
    rossi = rossi if rossi is not None else rossi_letti({"da": da - 86400})
    main_rossi, main_caso = defaultdict(list), defaultdict(list)
    noti = instabili_noti()
    for r in rossi:
        if r["ramo"] == "main" and r["evento"] == "push" and not r["caso"]:
            nuove = [x for x in r["prove"] if not any(rx.search(x) for _, rx in noti)]
            a_caso = r.get("dopo") or (r["prove"] and not nuove)
            (main_caso if a_caso else main_rossi)[r["sha"]] += (r["prove"] if a_caso else nuove) or [r["job"]]
    corsa = provate_da(prs, leggi("ci", da - 86400))
    riparazioni = {c: {n for n, k in x.items() if k >= PARTE * sum(x.values())} for c, x in carica("riparazioni.json", {}).items()
                   if "errore" not in x}
    out = []
    for p in unite:
        propri = {x for x in p["file"] if not GENERICI.search(x)}
        dopo = [c for c in prs if c["n"] != p["n"] and p["t"] < c["t"] <= p["t"] + entro * 86400
                and re.match(r"(fix|revert)", c["titolo"], re.I)]
        corr = [c["n"] for c in dopo if str(p["n"]) in riparazioni.get(str(c["n"]), {})]
        vicine = [c["n"] for c in dopo if c["n"] not in corr and propri & set(c["file"])]
        provata = corsa.get(p.get("merge"), "-")
        out.append({"n": p["n"], "main": main_rossi.get(provata, []), "main_caso": main_caso.get(provata, []),
                    "corr": corr, "vicine": vicine})
    return out


# --- difetti trovati prima dell'invio ----------------------------------------------

CHI = ("prove", "orchestratore", "rilettura", "manutentore", "main")
USO = ("uso: telemetria.sh difetto <ramo o lavoro> \"<che cosa>\" --chi " + "|".join(CHI)
       + " [--dati] [--da <pr>]\n  --dati: metteva a rischio i dati; --da: la PR che l'ha portato, quando si sa")


def difetto(a):
    """Una riga per difetto trovato, in difetti.jsonl."""
    chi, dati, da, resto, i = None, False, None, [], 0
    while i < len(a):
        if a[i] == "--dati":
            dati = True
        elif a[i] in ("--chi", "--da") and i + 1 < len(a):
            i += 1
            if a[i - 1] == "--chi":
                chi = a[i]
            else:
                da = a[i].lstrip("#")
        else:
            resto.append(a[i])
        i += 1
    if len(resto) != 2 or chi not in CHI or (da is not None and not da.isdigit()):
        print(USO, file=sys.stderr)
        return 2
    aggiungi("difetti", {"t": round(ORA), "lavoro": resto[0].rsplit("/", 1)[-1], "cosa": resto[1][:200],
                         "chi": chi, "dati": dati, "da": int(da) if da else None})
    print(f"difetto di {resto[0]} annotato ({chi}{', dati a rischio' if dati else ''})")
    return 0
