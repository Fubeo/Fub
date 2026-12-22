"""telemetria_ci.py: le corse della CI. La raccolta delle finite coi tempi dei
job, e l'avviso su quelle appese (`telemetria.sh appese`, dal custode)."""
import sys
from collections import defaultdict
from datetime import datetime

from telemetria_base import ORA, aggiungi, carica, gh, git, iso, leggi, mediana, minuti, salva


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
    visti = set(carica("ci-visti.json", [])) | {f'{x["id"]}-{x["tentativo"]}' for x in leggi("ci", ORA - 8 * 86400)}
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
        # Anche di una annullata: i job finiti prima dicono quanto è costata, e
        # quello ancora in giro chi l'ha tenuta ferma.
        if c["conclusion"] != "skipped" and limite_job > 0:
            limite_job -= 1
            try:
                rec["job"] = job_di(c["id"], c["run_attempt"])
            except Exception:
                pass
        aggiungi("ci", rec)
        visti.add(k)
        nuovi += 1
    salva("ci-visti.json", sorted(visti)[-20000:])
    salva("ci-aperte.json", [{"flusso": c["name"], "ramo": c["head_branch"], "evento": c["event"], "tentativo": c["run_attempt"],
                              "da": round(iso(c["run_started_at"]))} for c in corse if c["status"] == "in_progress"])
    return f"ci: {nuovi} corse nuove"


# --- corse appese ---------------------------------------------------------------

VOLTE = 3            # appesa: oltre il triplo della sua mediana
PAVIMENTO = 30 * 60  # e mai sotto la mezz'ora: i flussi da un minuto oscillano
SENZA_MEDIANA = 3 * 3600
MAIN_FERMO = 2 * 3600


def mediane_corse(ci):
    """{(flusso, gruppo): (mediana, casi)} delle corse verdi al primo tentativo;
    il gruppo è main o il resto, che fanno lavori diversi."""
    d = defaultdict(list)
    for x in ci:
        if x["esito"] == "success" and x["tentativo"] == 1 and x.get("durata") is not None:
            d[(x["flusso"], x["ramo"] == "main")].append(x["durata"])
    return {k: (mediana(v), len(v)) for k, v in d.items()}


def corse_appese(in_corso, mediane, adesso):
    """Le corse in giro da oltre il triplo della loro mediana: (corsa, da quanto,
    mediana, casi). Con meno di cinque casi vale un limite fisso di tre ore."""
    out = []
    for c in in_corso:
        da = adesso - (iso(c["run_started_at"]) or adesso)
        m, n = mediane.get((c["name"], c["head_branch"] == "main"), (None, 0))
        limite = max(VOLTE * m, PAVIMENTO) if n >= 5 else SENZA_MEDIANA
        if da > limite:
            out.append((c, da, m if n >= 5 else None, n))
    return out


def main_fermo(finite, commit, adesso):
    """main senza una corsa finita da oltre due ore mentre ha commit nuovi.
    `finite`: (quando, sha) delle corse finite verdi o rosse; `commit`: (quando,
    sha) di main, dal più nuovo. Conta la corsa sul commit più nuovo, non quella
    finita per ultima: un rilancio vecchio finisce dopo e prova di meno. Torna (da quanto, il primo commit senza prova,
    quanti) o None. Il conto parte dall'ultimo fra la fine di quella corsa e
    l'arrivo del primo commit non provato: una notte senza commit non conta."""
    provati = {}
    for t, s in finite:
        provati[s[:9]] = min(t, provati.get(s[:9], t))
    nuovi = []
    for t, s in commit:
        if s[:9] in provati:
            fine = provati[s[:9]]
            break
        nuovi.append((t, s))
    else:
        return None  # nessun commit provato fra quelli letti: non si può dire
    if not nuovi:
        return None
    da = adesso - max(fine, nuovi[-1][0])
    return (da, nuovi[-1][1], len(nuovi)) if da > MAIN_FERMO else None


def avvisi_appese():
    """Le corse che girano da troppo, coi job ancora in giro."""
    righe = []
    in_corso = gh(["api", "repos/{owner}/{repo}/actions/runs?status=in_progress&per_page=100", "--jq",
                   ".workflow_runs[] | {id, name, head_branch, run_started_at}"], timeout=60)
    for c, da, m, n in corse_appese(in_corso, mediane_corse(leggi("ci", ORA - 14 * 86400)), ORA):
        try:
            job = gh(["api", f'repos/{{owner}}/{{repo}}/actions/runs/{c["id"]}/jobs?per_page=100', "--jq",
                      '.jobs[] | select(.status == "in_progress") | {n: .name, a: .started_at}'], timeout=60)
        except Exception:
            job = []
        fermi = "; ".join(f'{j["n"]} da {minuti(ORA - (iso(j["a"]) or ORA))}' for j in job[:4])
        righe.append(f'appesa-{c["id"]}\tcorsa della CI appesa: {c["name"]} su {c["head_branch"]} ({c["id"]}) gira da {minuti(da)}, '
                     + (f"la mediana è {minuti(m)} su {n} corse" if m else "senza abbastanza corse per una mediana")
                     + (f"; job ancora in giro: {fermi}" if fermi else "")
                     + f'. Se è ferma davvero: gh run cancel {c["id"]}, poi fub rilancia')
    return righe


def avviso_main():
    """main senza prova da oltre due ore."""
    finite = gh(["api", "repos/{owner}/{repo}/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=60", "--jq",
                 '.workflow_runs[] | select(.conclusion == "success" or .conclusion == "failure") | [.updated_at, .head_sha]'], timeout=60)
    commit = [(int(t), s) for t, s in (r.split() for r in
              git("log", "--first-parent", "-200", "--format=%ct %H", "origin/main").splitlines())]
    f = main_fermo([(iso(t), s) for t, s in finite], commit, ORA)
    if not f:
        return []
    da, primo, n = f
    return [f"appesa-main-{primo[:9]}-{int(da // 21600)}\tmain senza una corsa della CI finita da {minuti(da)}: "
            f"{n} commit senza prova, il primo è {primo[:9]}. Guarda la corsa in giro su main (gh run list --branch main)"]


def appese():
    """Righe «chiave<TAB>avviso» per la casella del custode: una volta per corsa,
    e per main di nuovo ogni sei ore finché resta fermo. Un controllo che cade
    non toglie l'altro."""
    righe = []
    for f in (avvisi_appese, avviso_main):
        try:
            righe += f()
        except Exception as e:
            print(f"appese: {f.__name__} saltato ({str(e)[:120]})", file=sys.stderr)
    return righe
