"""telemetria_contesto.py: quanto contesto riempiono i comandi dell'agente.

Legge, come raccogli_agente di telemetria.py, i registri di Claude Code del
repo, e per ogni chiamata a Bash o a Read conta i caratteri del comando e
quelli dell'uscita: l'uscita resta nella conversazione e si rilegge a ogni
chiamata dopo. Tiene per giorno i conti per tipo di comando, il testo che si
ripete nei comandi e si può evitare, le uscite più grandi (solo l'inizio del
comando) e i pezzi di file letti più volte. Tutto resta su questa macchina,
in $FUB_STATO/telemetria/contesto*.json."""
import json
import os
import re
from collections import Counter
from datetime import datetime, timedelta

GIORNI_TENUTI = 21
PRIMO_GIRO = 300 * 2 ** 20  # un registro mai letto: solo la sua coda
GRANDE = 20_000  # un'uscita da qui in su pesa come un file intero

SALTA = re.compile(r"^(cd|export|\.|source|mkdir|echo|printf|set|true|for|do|done|then|fi|if|else|elif|while|"
                   r"local|wait|sleep|[A-Za-z_]\w*=\S*)(\s|$)")
ASSEGNA = re.compile(r"(?:^|[;&\n]\s*)([A-Za-z_]\w*)=([^\s;&|]+)")


def _carica(t, nome, vuoto):
    try:
        with open(os.path.join(t, nome)) as f:
            return json.load(f)
    except (OSError, ValueError):
        return vuoto


def _salva(t, nome, dati):
    p = os.path.join(t, nome)
    with open(p + ".nuovo", "w") as f:
        json.dump(dati, f, ensure_ascii=False)
    os.replace(p + ".nuovo", p)


def tipo(cmd):
    """Il primo comando che conta: `git show`, `gh pr view`, `fub area`, `sed`…"""
    for s in re.split(r";|&&|\|\||\n|\|", cmd):
        s = s.strip()
        if not s or s.startswith("#") or SALTA.match(s):
            continue
        w = [x for x in s.split() if not re.match(r"^[A-Z_][A-Z0-9_]*=", x)]
        if not w:
            continue
        if w[0] == "command" and len(w) > 1:
            w = w[1:]
        h = w[0].rsplit("/", 1)[-1]
        if h.endswith(".sh") and "fub-strumenti" in w[0]:
            return "fub " + h[:-3]
        if h in ("git", "gh", "fub"):
            a = w[1:]
            while a and a[0].startswith("-"):
                a = a[2:] if a[0] in ("-C", "-c") else a[1:]
            return " ".join([h] + a[:2 if h == "gh" else 1])
        if h.startswith("python"):
            return "python"
        return h[:20]
    return "?"


def frammenti(repo):
    """Il testo che si ripete nei comandi e si può evitare, col suo rimedio."""
    r = re.escape(repo.rstrip("/"))
    return (
        ("cd al repo", re.compile(rf"(?:^|[;&|(]\s*)cd {r}/?(?=\s*(?:[;&|)]|$))", re.M)),
        ("cd in un worktree", re.compile(rf"(?:^|[;&|(]\s*)cd (?:{r}/)?\.claude/worktrees/\S+", re.M)),
        ("percorso assoluto del repo", re.compile(rf"{r}/")),
        ("export PATH", re.compile(r"export PATH=\S+")),
        ("corpo di una PR a mano", re.compile(r"-X +PATCH +\S*pulls/\d+")),
    )


def _espandi(cmd):
    """Le variabili assegnate nel comando stesso (`W=…; sed -n … $W/x`)."""
    for nome, val in ASSEGNA.findall(cmd):
        v = val.strip("'\"")
        cmd = re.sub(r"\$\{?" + nome + r"\b\}?", lambda _: v, cmd)
    return cmd


def bersaglio(cmd, repo):
    """Il pezzo letto: `file:prima riga` per sed -n, cat, git show, Read."""
    c = _espandi(cmd)
    file = r"[\"']?([^\s|;&<>()$\"'-][^\s|;&<>()$\"']*)"
    m = re.search(r"\bsed -n '?(\d+)(?:,\d+)?p'? +" + file, c)
    if m:
        t = f"{m.group(2)}:{m.group(1)}"
    else:
        m = (re.search(r"\bgit (?:--no-pager )?(?:-C \S+ )?show ([^\s|;&$]+:[^\s|;&$]+)", c)
             or re.search(r"\b(?:command )?cat " + file, c))
        if not m:
            return None
        dopo = c[m.end():]
        if re.match(r"\s*\| *(grep|wc|jq|awk)\b", dopo):
            return None  # una ricerca, non una lettura
        riga = re.search(r"\| *sed -n '?(\d+)", dopo)
        t = m.group(1) + (f":{riga.group(1)}" if riga else "")
    return t.replace(repo.rstrip("/") + "/", "").replace(".claude/worktrees/", "")


def _giorno(ts):
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone().strftime("%Y-%m-%d")
    except (AttributeError, ValueError):
        return None


def _lunghezza(cont):
    if isinstance(cont, list):
        return sum(len(x.get("text", "")) for x in cont if isinstance(x, dict))
    return len(cont or "")


def raccogli(cur, cartella, repo, t):
    if not os.path.isdir(cartella):
        return "contesto: nessun registro"
    posizioni = cur.setdefault("contesto", {})
    giorni = _carica(t, "contesto.json", {})
    aperti = _carica(t, "contesto-aperti.json", {})
    primo = (datetime.now() - timedelta(days=GIORNI_TENUTI)).strftime("%Y-%m-%d")
    fr = frammenti(repo)
    nuove = 0
    for nome in sorted(os.listdir(cartella)):
        if not nome.endswith(".jsonl"):
            continue
        p = os.path.join(cartella, nome)
        mis = os.path.getsize(p)
        da = posizioni.get(nome, max(0, mis - PRIMO_GIRO))
        if mis < da:
            da = 0
        with open(p, "rb") as f:
            f.seek(da)
            while True:
                riga = f.readline()
                if not riga or not riga.endswith(b"\n"):
                    break
                da = f.tell()
                if b'"tool_use"' not in riga and b'"tool_result"' not in riga:
                    continue
                try:
                    d = json.loads(riga)
                except ValueError:
                    continue
                if d.get("isSidechain"):
                    continue
                g = _giorno(d.get("timestamp"))
                c = (d.get("message") or {}).get("content")
                if not g or g < primo or not isinstance(c, list):
                    continue
                for b in c:
                    if not isinstance(b, dict):
                        continue
                    if b.get("type") == "tool_use" and b.get("name") in ("Bash", "Read"):
                        i = b.get("input") or {}
                        if b["name"] == "Bash":
                            cmd = i.get("command", "")
                            k, bs = tipo(cmd), bersaglio(cmd, repo)
                            fram = {n: [len(x), sum(map(len, x))] for n, r in fr if (x := r.findall(cmd))}
                        else:
                            cmd = i.get("file_path", "")
                            k, fram = "Read", {}
                            bs = cmd.replace(repo.rstrip("/") + "/", "").replace(".claude/worktrees/", "")
                            bs += f":{i['offset']}" if i.get("offset") else ""
                        inizio = re.sub(r"\s+", " ", cmd.replace(repo.rstrip("/") + "/", ""))[:90]
                        aperti[b["id"]] = [g, k, len(cmd), inizio, bs, fram]
                    elif b.get("type") == "tool_result" and b.get("tool_use_id") in aperti:
                        g0, k, lc, inizio, bs, fram = aperti.pop(b["tool_use_id"])
                        n = _lunghezza(b.get("content"))
                        x = giorni.setdefault(g0, {"n": 0, "cmd": 0, "out": 0, "tipi": {}, "fram": {},
                                                   "grandi": [], "letture": {}})
                        x["n"] += 1
                        x["cmd"] += lc
                        x["out"] += n
                        tp = x["tipi"].setdefault(k, [0, 0, 0])
                        tp[0] += 1
                        tp[1] += lc
                        tp[2] += n
                        for nf, (cn, cc) in fram.items():
                            v = x["fram"].setdefault(nf, [0, 0])
                            v[0] += cn
                            v[1] += cc
                        x["grandi"] = sorted(x["grandi"] + [[n, k, inizio]], reverse=True)[:8]
                        if bs:
                            x["letture"][bs] = x["letture"].get(bs, 0) + 1
                        nuove += 1
        posizioni[nome] = da
    for g in [g for g in giorni if g < primo]:
        del giorni[g]
    for x in giorni.values():
        x["letture"] = dict(Counter(x["letture"]).most_common(300))
    _salva(t, "contesto.json", giorni)
    _salva(t, "contesto-aperti.json", dict(list(aperti.items())[-400:]))
    return f"contesto: {nuove} chiamate nuove"


def _periodo(t, da):
    primo = datetime.fromtimestamp(da).strftime("%Y-%m-%d")
    return {g: v for g, v in sorted(_carica(t, "contesto.json", {}).items()) if g >= primo}


def _somma(giorni):
    s = {"n": 0, "cmd": 0, "out": 0, "tipi": {}, "fram": {}, "grandi": [], "letture": Counter()}
    for x in giorni.values():
        for k in ("n", "cmd", "out"):
            s[k] += x[k]
        for k, v in x["tipi"].items():
            s["tipi"][k] = [a + b for a, b in zip(s["tipi"].get(k, [0, 0, 0]), v)]
        for k, v in x["fram"].items():
            s["fram"][k] = [a + b for a, b in zip(s["fram"].get(k, [0, 0]), v)]
        s["grandi"] = sorted(s["grandi"] + x["grandi"], reverse=True)[:8]
        s["letture"].update(x["letture"])
    return s


def _mila(n):
    return f"{n / 1e6:.1f} M".replace(".", ",") if n >= 1e6 else f"{n / 1e3:.0f} mila"


def breve(t, da):
    s = _somma(_periodo(t, da))
    if not s["n"]:
        return None
    return (f"  contesto: {s['n']} chiamate a Bash e Read, comandi {_mila(s['cmd'])} caratteri, "
            f"uscite {_mila(s['out'])}")


def sezione(t, da):
    giorni = _periodo(t, da)
    r = ["", "## Contesto", ""]
    if not giorni:
        return r + ["- Nessuna chiamata raccolta nel periodo."]
    for g, x in giorni.items():
        r.append(f"- {g}: {x['n']} chiamate a Bash e Read; comandi {_mila(x['cmd'])} caratteri, uscite "
                 f"{_mila(x['out'])} (circa {_mila((x['cmd'] + x['out']) / 4)} token entrati nel contesto, "
                 "poi riletti a ogni chiamata).")
    s = _somma(giorni)
    tot = max(s["out"], 1)
    tipi = sorted(s["tipi"].items(), key=lambda kv: -kv[1][2])[:7]
    r.append("- Le uscite per tipo di comando: " + "; ".join(
        f"{k} {v[2] / tot:.0%} ({v[0]} volte, in media {v[2] // max(v[0], 1)} car)" for k, v in tipi) + ".")
    fr = [(k, v) for k, v in s["fram"].items() if v[0]]
    if fr:
        r.append("- Testo evitabile nei comandi: " + "; ".join(
            f"{k} {v[0]} volte ({_mila(v[1])} car)" for k, v in sorted(fr, key=lambda kv: -kv[1][1])) + ".")
    if s["grandi"]:
        r.append("- Le uscite più grandi: " + "; ".join(
            f"{_mila(n)} car «{i[:70]}»" for n, _, i in s["grandi"][:5]) + ".")
    rip = [(b, n) for b, n in s["letture"].most_common(6) if n >= 3]
    if rip:
        r.append("- Gli stessi pezzi letti più volte: " + "; ".join(f"«{b[-70:]}» {n} volte" for b, n in rip) + ".")
    return r


def consigli(t, da):
    s = _somma(_periodo(t, da))
    c = []
    if s["n"] < 50:
        return c
    f = s["fram"]
    cd = f.get("cd al repo", [0, 0])[0] + f.get("cd in un worktree", [0, 0])[0]
    if cd >= 10:
        c.append(f"Contesto: {cd} `cd` nei comandi, al repo o in un worktree: la shell resta già nel repo; "
                 "percorsi relativi a lui e `git -C`.")
    ass = f.get("percorso assoluto del repo", [0, 0])
    if ass[1] > 0.02 * max(s["cmd"], 1):
        c.append(f"Contesto: il percorso assoluto del repo è il {ass[1] / max(s['cmd'], 1):.0%} del testo dei "
                 f"comandi ({ass[0]} volte): dal repo bastano i percorsi relativi.")
    if f.get("export PATH", [0])[0] >= 5:
        c.append(f"Contesto: {f['export PATH'][0]} righe `export PATH=…`: `fub env [-C <cartella>] <comando>`.")
    if f.get("corpo di una PR a mano", [0])[0]:
        c.append("Contesto: il corpo di una PR cambiato a mano con `gh api -X PATCH`: `fub corpo <pr> <file>`.")
    grandi = [x for x in s["grandi"] if x[0] >= GRANDE]
    if len(grandi) >= 3:
        c.append(f"Contesto: {len(grandi)} uscite da {_mila(GRANDE)} caratteri in su (la più grande "
                 f"«{grandi[0][2][:60]}», {_mila(grandi[0][0])}): diff e file a pezzi (`--stat`, poi i file "
                 "che servono; `sed -n` sulle righe).")
    for b, n in s["letture"].most_common(3):
        if n >= 4:
            c.append(f"Contesto: «{b[-70:]}» letto {n} volte: tieni ciò che serve dalla prima lettura.")
    return c
