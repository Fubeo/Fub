// Le scorciatoie che si contendono un gesto, guardando il registro fermo: due
// comandi sullo stesso accordo, uno coperto dal proprio prefisso, uno scritto in
// un modo che non si può premere. La sintassi degli accordi sta in `commands.ts`,
// che da qui non importa niente: i due moduli finiscono in pezzi diversi dell'app.
import { t } from "../i18n/strings";
import {
  equalChords,
  fold,
  foldedKey,
  parseAlternatives,
  rejectedChords,
  type Chord,
  type CommandEntry,
} from "./commands";
import { typedForms } from "./key-place";

/// Due o più comandi sullo stesso accordo, raggruppati.
///
/// È l'unica cosa di questa voce che senza pensarci non verrebbe gratis: la
/// palette mostra l'accordo di ognuno, ma nessuno guarda venti righe per
/// scoprire che due dicono `Mod-g`. Il confronto è sull'accordo **normalizzato**
/// — i modificatori ordinati e minuscoli — o `Shift-Mod-g` e `Mod-Shift-g`
/// sarebbero due accordi diversi per la tastiera e uguali per le dita. Ed è
/// sulla forma piegata: `Ctrl-Tab` e `Mod-Tab` sono lo stesso gesto fuori dal
/// Mac. Conta anche come si batte (`typedForms`): `Mod-/` e `Mod-Shift-7` sono lo
/// stesso gesto su una tastiera italiana.
export function conflicts(entries: CommandEntry[]): CommandEntry[][] {
  return collisions(entries).map(({ group }) => group);
}

/// I gruppi di `conflicts`, ognuno con l'accordo conteso.
function collisions(entries: CommandEntry[]): { chord: string; group: CommandEntry[] }[] {
  const forms: Map<string, Map<string, CommandEntry>>[] = [];
  for (const entry of entries) {
    for (const chords of parseAlternatives(entry.binding) ?? []) {
      typedForms(chords).forEach((typed, form) => {
        const byChord = (forms[form] ??= new Map());
        const chord = foldedKey(typed);
        byChord.set(chord, (byChord.get(chord) ?? new Map<string, CommandEntry>()).set(entry.id, entry));
      });
    }
  }
  const found: { chord: string; group: CommandEntry[] }[] = [];
  forms.forEach((byChord, form) => {
    for (const [chord, byId] of byChord) {
      const group = [...byId.values()];
      // Una tastiera ripete i conflitti dell'accordo com'è scritto: si dicono una volta.
      const said = form > 0 && found.some((one) => group.every((entry) => one.group.includes(entry)));
      if (group.length > 1 && !said) found.push({ chord, group });
    }
  });
  return found;
}

/// Le scorciatoie rese **irraggiungibili** perché un'altra è un loro prefisso.
///
/// È il conflitto che nasce con le sequenze e che `conflicts` non può vedere:
/// `Mod-k` e `Mod-k d` non sono lo stesso accordo, sono uno l'inizio dell'altro,
/// e per la regola di `advance` il short vince e il lungo non si preme mai. Detto
/// all'avvio insieme agli altri, è una riga da sistemare nelle impostazioni;
/// scoperto premendo, sarebbe una tastiera che qualche volta non risponde.
export function shadowedPrefixes(
  entries: CommandEntry[],
): { short: CommandEntry; long: CommandEntry[] }[] {
  const read = entries.flatMap((entry) =>
    (parseAlternatives(entry.binding) ?? []).map((chords) => ({ entry, chords })));
  const result: { short: CommandEntry; long: CommandEntry[] }[] = [];
  for (const short of read) {
    const long = read
      .filter((candidate) =>
        candidate.entry.id !== short.entry.id &&
        candidate.chords.length > short.chords.length &&
        startsLike(short.chords, candidate.chords))
      .map((candidate) => candidate.entry);
    if (long.length > 0) result.push({ short: short.entry, long });
  }
  return result;
}

/// `long` comincia battendo `short`, su almeno una tastiera (`typedForms`).
function startsLike(short: Chord[], long: Chord[]): boolean {
  const written = typedForms(long);
  return typedForms(short).some((typed, form) =>
    typed.every((a, i) => equalChords(fold(a), fold(written[form]![i]!))));
}

export type KeybindingIssue =
  | { readonly type: "collision"; readonly chord: string; readonly commands: readonly CommandEntry[] }
  | { readonly type: "shadowed"; readonly chord: string; readonly short: CommandEntry; readonly long: readonly CommandEntry[] }
  | { readonly type: "invalid"; readonly binding: string; readonly command: CommandEntry };

/** Typed data for the shortcuts panel: filter without parsing localized prose. */
export function keybindingIssues(entries: CommandEntry[], filter = ""): KeybindingIssue[] {
  const visible = entries.filter((entry) =>
    `${entry.id} ${entry.title} ${entry.binding ?? ""}`.toLocaleLowerCase()
      .includes(filter.toLocaleLowerCase()));
  const shown = new Set(visible.map((entry) => entry.id));
  return [
    ...collisions(entries).filter(({ group }) => group.some((entry) => shown.has(entry.id)))
      .map(({ chord, group }): KeybindingIssue => ({ type: "collision", chord, commands: group })),
    ...shadowedPrefixes(entries).filter(({ short, long }) =>
      shown.has(short.id) || long.some((entry) => shown.has(entry.id)))
      .map(({ short, long }): KeybindingIssue => ({
        type: "shadowed", chord: short.binding ?? "", short, long,
      })),
    ...rejectedChords(visible).map((command): KeybindingIssue => ({
      type: "invalid", binding: command.binding ?? "", command,
    })),
  ];
}
/// Tutto ciò che non torna negli accordi, in una frase, o `null` se torna tutto.
///
/// Le tre cose si dicono insieme perché chiedono la stessa cosa a chi legge —
/// aprire le impostazioni e cambiare una riga — e perché sono tre modi di avere
/// un comando che non risponde: due che se lo contendono, uno coperto dal
/// proprio prefisso, uno scritto in un modo che non si può premere. Ognuna
/// **nomina i comandi**: «hai due comandi sullo stesso tasto» manda a cercare
/// quali.
export function conflictMessage(entries: CommandEntry[]): string | null {
  const phrases: string[] = [];
  for (const g of conflicts(entries)) {
    phrases.push(
      t("commands.conflict", {
        chord: g[0]!.binding ?? "",
        commands: g.map((e) => e.title).join(", "),
      }),
    );
  }
  for (const { short, long } of shadowedPrefixes(entries)) {
    phrases.push(
      t("commands.shadowed", {
        chord: short.binding ?? "",
        command: short.title,
        commands: long.map((e) => `${e.title} («${e.binding}»)`).join(", "),
      }),
    );
  }
  for (const entry of rejectedChords(entries)) {
    phrases.push(t("commands.rejected", { chord: entry.binding ?? "", command: entry.title }));
  }
  return phrases.length === 0 ? null : phrases.join(" ");
}
