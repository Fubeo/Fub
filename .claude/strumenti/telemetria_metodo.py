"""telemetria_metodo.py: l'analisi del metodo di lavoro, una lettura e una
risposta. Al più due volte al giorno, e solo se si è lavorato abbastanza, il
custode scrive un foglio corto e mette un avviso nella casella; chi lavora
risponde con `telemetria.sh analisi`. Un cambio da provare è un esperimento
(telemetria_assetti.cambio con la misura attesa): il suo controllo torna nel
foglio alla data detta."""
import os
import sys
from datetime import datetime

from telemetria_assetti import (MISURE, Fatti, assetto, cambi, cambio, confronta, descrivi, esperimenti,
                                leggi_atteso, nomi, quando, riassunto, senza_verdetto, testo_confronto)
from telemetria_condizioni import agenti_veri, domande, fascia
from telemetria_base import LOG, ORA, STATO, aggiungi, carica, leggi, minuti, salva
from telemetria_lavori import lavori

RIGHE = 60           # il foglio si legge in una volta
DISTANZA = 10 * 3600
AL_GIORNO = 2
PR_MINIME = 5        # con meno PR unite dall'ultimo foglio non c'è niente da dire


# --- le perdite di tempo -----------------------------------------------------------------

def perdite(da, tempi, caso):
    """(secondi, che cosa) dal più grande. `tempi`: tempi_pr del rapporto;
    `caso`: i secondi dei job rossi a caso. Sono somme di cose che possono
    andare insieme: dicono dove guardare, non quanto si guadagnerebbe."""
    cl = leggi("cluster", da)
    ci = [x for x in leggi("ci", da) if x["flusso"] == "CI" and x["esito"] == "cancelled" and x.get("durata")]
    ann = [x for x in ci if x["ramo"] != "main"]
    # Su main quella sostituita in coda non ha job: aspettava, non lavorava.
    ann_main = [x for x in ci if x["ramo"] == "main" and x.get("job")]
    fermati = [x for x in cl if x["rc"] == 124]
    ls = lavori(da)
    voci = [(sum(x["attesa"] for x in cl), f"attesa in fila sul cluster, {len(cl)} prove"),
            (sum(x["durata"] for x in ann), f"corse sulle PR annullate a metà, {len(ann)}"),
            (sum(x["durata"] for x in ann_main), f"corse su main annullate, {len(ann_main)}"
             + (f", la più lunga {minuti(max(x['durata'] for x in ann_main))}" if ann_main else "")),
            (caso, "job rossi a caso da rifare"),
            (sum(x["agente"] for x in tempi), "PR ad aspettare chi lavora dopo un avviso"),
            (sum(x["manutentore"] for x in tempi), "PR ad aspettare una scelta del manutentore"),
            (sum(x["correzioni"] for x in ls), f"dal primo invio all'approvazione, {len(ls)} lavori (CI e correzioni)"),
            (sum(x["lavoro"] for x in fermati), f"prove fermate dal tempo massimo, {len(fermati)}"),
            (sum(x.get("minuti", 0) for x in leggi("stallo", da)) * 60, "lavoro fermo senza una pausa")]
    return sorted((v for v in voci if v[0] > 600), key=lambda v: -v[0])


# --- gli esperimenti -----------------------------------------------------------------------

def proposta(e, righe):
    """Che cosa fare di un esperimento arrivato al controllo: tieni, togli o
    rinvia. Un cambio che non dà niente si toglie, anche dopo un rinvio solo."""
    r = next((x for x in righe if x["misura"] == e["atteso"]["misura"]), None)
    v = r["verdetto"] if r else "non si può dire"
    # Il verdetto dice se è meglio nel verso buono della misura; un esperimento
    # può aspettarsi l'altro (più corse, per esempio, in cambio di altro).
    if v in ("meglio", "peggio") and e["atteso"].get("verso", "giù") != MISURE[e["atteso"]["misura"]][2]:
        v = "peggio" if v == "meglio" else "meglio"
    if any(x["verdetto"] == "peggio" and MISURE[x["misura"]][1] == "qualità" for x in righe):
        return "togli", "la qualità è peggiorata"
    if v == "meglio":
        return "tieni", "la misura è andata nel verso atteso"
    if v in ("peggio", "uguale"):
        return "togli", f"la misura {'è andata nel verso opposto' if v == 'peggio' else 'è rimasta uguale'}"
    if e.get("rinvii"):
        return "togli", "dopo un rinvio non si vede ancora niente"
    return "rinvia", r["perche"] if r else "la misura non si può confrontare"


def simili(e, r):
    """Perché il prima e il dopo di un esperimento non si confrontano, o None:
    pochi casi contro quelli decisi all'inizio, o un numero di agenti diverso."""
    if min(len(r["prima"]), len(r["dopo"])) < e.get("casi_minimi", 0):
        return f"meno dei {e['casi_minimi']} casi decisi all'inizio"
    prima, dopo = e.get("agenti_veri"), agenti_veri(e["t"], e["controllo"])
    if "agenti" in e["voci"] or fascia(prima) and fascia(prima) == fascia(dopo):
        return None
    detto = [f"{x:.1f}" if x is not None else "sconosciuti" for x in (prima, dopo)]
    return f"agenti attivi in media prima {detto[0]}, dopo {detto[1]}"


def righe_esperimenti(tutti, fatti):
    out = []
    for e in esperimenti():
        c = next(x for x in tutti if x["id"] == e["id"])
        m = e["atteso"]["misura"]
        testa = f"- [{e['id']}] {e['testo'][:90]}: atteso {MISURE[m][0]} ({m}) {e['atteso']['verso']}"
        if e["controllo"] > ORA:
            out.append(f"{testa}; si controlla il {quando(e['controllo'])}.")
            continue
        misure = {m} | {k for k, v in MISURE.items() if v[1] == "qualità"}
        rs = confronta(c, tutti, fatti, [k for k in MISURE if k in misure])
        r = next(x for x in rs if x["misura"] == m)
        if (no := simili(e, r)):
            r["verdetto"], che, perche = "non confrontabile", "togli" if e["rinvii"] else "rinvia", no
        else:
            che, perche = proposta(e, rs)
        out.append(f"{testa}. DA CHIUDERE: prima {riassunto(m, r['prima'])}, dopo {riassunto(m, r['dopo'])}, {r['verdetto']}. "
                   f"Proposta: {che}, {perche} (--esito {e['id']} {che}).")
    return out


# --- il foglio ---------------------------------------------------------------------------------

RISPOSTA = """## Risposta, un comando

fub telemetria analisi --bene "<che cosa è andato bene>" --costo "<che cosa è costato>" --togli "<che cosa si può togliere, o niente>"
  [--prova "<un cambio>" --atteso "<misura> giù" --controllo <giorni>] [--esito <id> tieni|togli|rinvia]
Applica da te ciò che è già di tua competenza; limiti, riletture, qualità, sicurezza e spesa si propongono al manutentore."""


def foglio(da, perse):
    """Il testo del foglio, al più RIGHE righe."""
    tutti = cambi()
    dal, st = assetto()
    # Un controllo può arrivare a trenta giorni, più i rinvii.
    fatti = Fatti(min([ORA - 22 * 86400] + [e["t"] - 15 * 86400 for e in esperimenti()]))
    ls = lavori(da)
    r = [f"# Il metodo di lavoro, {quando(ORA)}", "",
         f"Dal {quando(da)}: {len(ls)} PR unite. I numeri dicono se prima e dopo sono diversi, mai perché.", "",
         "## Assetto di adesso", "", f"- {f'Dal {quando(dal)}: ' if dal else ''}{descrivi(st)}."]
    nuovi = [c for c in tutti if c["t"] >= da][::-1]
    r += ["", "## Le sette domande", ""] + domande(da)
    r += ["", "## Che cosa è cambiato", ""] + (
        [f"- {quando(c['t'])} [{c['id']}] {c['testo'][:100]}" + (f" (#{c['pr']})" if c.get("pr") else "") + f": {', '.join(c['voci'])}"
         for c in nuovi[:6]] or ["- Niente."])
    if len(nuovi) > 6:
        r.append(f"- E altri {len(nuovi) - 6}: fub telemetria confronto li elenca.")
    r += ["", "## Prima e dopo", ""]
    mostrati, muti = 0, []
    for c in [c for c in tutti if c["t"] >= ORA - 7 * 86400][::-1][:15]:
        t = testo_confronto(c, tutti, fatti, corto=True)
        if not any("→" in x for x in t[2:]):
            muti.append(c)
        elif mostrati < 2:
            mostrati += 1
            r += ["- " + t[0]] + t[2:9]
    if muti:
        r.append(f"- Non si può dire per {len(muti)} cambi della settimana (pochi casi o altri cambi insieme): " + nomi(muti, 3) + ".")
    if not mostrati and not muti:
        r.append("- Nessun cambio negli ultimi sette giorni.")
    r += ["", "## Le tre perdite di tempo più grandi", ""] + (
        [f"- {minuti(s)}: {che}." for s, che in perse[:3]] or ["- Niente sopra i dieci minuti."])
    r += ["", "## Esperimenti aperti", ""] + (righe_esperimenti(tutti, fatti)[:6] or ["- Nessuno."])
    ult = leggi("analisi")[-1:]
    if ult:
        r += ["", f"Ultima analisi, {quando(ult[0]['t'])}: da togliere «{ult[0]['togli'][:160]}»."]
    coda = [""] + RISPOSTA.split("\n")
    return "\n".join(r[:RIGHE - len(coda)] + coda) + "\n"


def da_fare(fogli, risposte, unite, pausa, adesso):
    """None se è ora di un foglio, o perché no. `fogli` e `risposte`: istanti;
    `unite`: gli istanti delle PR unite."""
    if pausa:
        return "in pausa"
    ultimo = max(fogli, default=0)
    if adesso - ultimo < DISTANZA:
        return "l'ultimo foglio è recente"
    giorno = datetime.fromtimestamp(adesso).date()
    if sum(datetime.fromtimestamp(t).date() == giorno for t in fogli) >= AL_GIORNO:
        return "già due fogli oggi"
    if ultimo and max(risposte, default=0) < ultimo and adesso - ultimo < 86400:
        return "l'ultimo foglio aspetta ancora una risposta"
    if sum(t > max(ultimo, adesso - 86400 * 2) for t in unite) < PR_MINIME:
        return "troppo poco lavoro dall'ultimo foglio"
    return None


def prepara(perse):
    """Dal giro orario: se è ora, il foglio in $FUB_LOG e l'avviso nella casella.
    `perse(da)` dà le perdite: si calcola solo se il foglio si fa."""
    st = carica("metodo.json", {"fogli": []})
    no = da_fare(st["fogli"], [x["t"] for x in leggi("analisi")], [p["t"] for p in leggi("pr", ORA - 2 * 86400) if p.get("unita")],
                 os.path.exists(os.path.join(STATO, "pausa")), ORA)
    if no:
        return f"metodo: {no}"
    da = max(st["fogli"], default=ORA - 86400)
    f = os.path.join(LOG, f"metodo-{datetime.fromtimestamp(ORA):%Y-%m-%d-%H%M}.md")
    with open(f, "w") as out:
        out.write(foglio(da, perse(da)))
    st = {"fogli": (st["fogli"] + [round(ORA)])[-20:], "ultimo": f}
    salva("metodo.json", st)
    segno = datetime.fromtimestamp(ORA).strftime("%m-%d %H:%M")
    testo = "metodo: il foglio dell'analisi è pronto, una lettura e una risposta (fub telemetria foglio)"
    with open(os.path.join(STATO, "casella"), "a") as c:
        c.write(f"{segno} {testo}\n--\n")
    with open(os.path.join(STATO, "eventi.log"), "a") as ev:
        ev.write(f"{segno} DA VEDERE {testo}\n")
    return f"metodo: {f}"


# --- la risposta ------------------------------------------------------------------------------------

USO = ('uso: telemetria.sh analisi --bene "<…>" --costo "<…>" --togli "<…>" [--prova "<un cambio>" --atteso "<misura> giù|su" '
       '[--controllo <giorni>]] [--esito <id> tieni|togli|rinvia]...\n  misure: ' + ", ".join(MISURE))


def analisi(a):
    """Registra la risposta al foglio, un esperimento nuovo e gli esiti dei vecchi."""
    v, esiti, i = {}, [], 0
    try:
        while i < len(a):
            if a[i] == "--esito":
                esiti.append((a[i + 1], a[i + 2]))
                i += 3
            elif a[i] in ("--bene", "--costo", "--togli", "--prova", "--atteso", "--controllo") and a[i][2:] not in v:
                v[a[i][2:]] = a[i + 1].strip()
                i += 2
            else:
                raise ValueError(f"non capisco «{a[i]}» (ogni voce una volta sola: un cambio da provare alla volta)")
        aperti = {e["id"] for e in esperimenti()}
        for k, che in esiti:
            if k not in aperti:
                raise ValueError(f"nessun esperimento aperto [{k}]")
            if che not in ("tieni", "togli", "rinvia"):
                raise ValueError(f"l'esito è tieni, togli o rinvia, non «{che}»")
        if not all(v.get(k) for k in ("bene", "costo", "togli")):
            raise ValueError("servono --bene, --costo e --togli («niente» se non c'è niente)")
        if ("prova" in v) != ("atteso" in v) or ("atteso" in v and not leggi_atteso(v["atteso"])):
            raise ValueError("un cambio da provare vuole la misura attesa: --prova \"…\" --atteso \"<misura> giù\"")
        if "controllo" in v and not (v["controllo"].isdigit() and 1 <= int(v["controllo"]) <= 30):
            raise ValueError("il controllo va da 1 a 30 giorni")
        # Tutto si controlla prima di scrivere: una risposta entra intera o per niente.
        chiusi = {k for k, che in esiti if che != "rinvia"}
        if "atteso" in v:
            m = leggi_atteso(v["atteso"])["misura"]
            if (no := senza_verdetto(m)):
                raise ValueError(no)
            if (e := next((e for e in esperimenti() if e["atteso"]["misura"] == m and e["id"] not in chiusi), None)):
                raise ValueError(f"su «{m}» c'è già un esperimento aperto, [{e['id']}] {e['testo']}: uno alla volta per misura")
    except (ValueError, IndexError) as e:
        print(f"{e or 'manca un valore'}\n{USO}", file=sys.stderr)
        return 2
    if esiti:  # prima gli esiti: chiudono l'esperimento che occupa la misura
        for k, che in esiti:
            aggiungi("esiti", {"t": round(ORA), "id": k, "esito": che, **({"controllo": round(ORA + 3 * 86400)} if che == "rinvia" else {})})
            print(f"[{k}] {che}" + (": si ricontrolla fra tre giorni" if che == "rinvia" else ": toglilo e annotalo (fub telemetria cambio)" if che == "togli" else ""))
    if "prova" in v:
        rc = cambio([v["prova"], "--atteso", v["atteso"], *(["--controllo", v["controllo"]] if "controllo" in v else [])])
        if rc:
            return rc
    aggiungi("analisi", {"t": round(ORA), "bene": v["bene"][:400], "costo": v["costo"][:400], "togli": v["togli"][:400],
                         "prova": v.get("prova")})
    print("analisi registrata")
    return 0


def mostra(perse, ora=False):
    """L'ultimo foglio scritto; con `ora`, uno calcolato adesso e non registrato."""
    st = carica("metodo.json", {"fogli": []})
    f = st.get("ultimo")
    if not ora and f and os.path.exists(f):
        return open(f, errors="replace").read()
    da = max(st["fogli"], default=ORA - 86400)
    return foglio(da, perse(da))
