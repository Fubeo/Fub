// Le Statistiche del finto del banco: la view della barra di stato che conta
// le parole della nota davanti.
//
// Era un albero fisso, «412 parole · 2 min di lettura», uguale per ogni nota:
// una nota nuova, appena nata col pulsante, diceva 412 parole, e una sonda lo
// ha preso per un conteggio rimasto indietro (il difetto visto da BQ). Il
// provider vero (`crates/fub-features/src/stats.rs`) conta la nota del
// contesto pubblicato dalla shell, e così fa adesso il finto: stesse righe,
// stesse frasi dei cataloghi, la stessa regola sulla modalità e sulla
// selezione.
//
// Differenze dichiarate dal provider vero, che sulle note della scenografia
// non cambiano il numero: le parole sono le sequenze di non-spazi (il vero
// conta anche ogni ideogramma CJK come una parola) e i commenti `{>>…<<}` si
// contano come testo. Un formato strutturato (una lavagna, una Base) il vero
// lo conta sulla proiezione del modello, che il finto non ha: la barra tace.
import type { SelectionSet, UiNode, ViewContext } from "../src/host/contract";

/// Parole al minuto: `WPM` del provider.
const WPM = 200;

export interface TextStats {
  readonly words: number;
  readonly chars: number;
}

/// Parole e caratteri come li conta un umano: i caratteri sono code point.
export function countText(text: string): TextStats {
  return { words: text.split(/\s+/u).filter((part) => part !== "").length, chars: [...text].length };
}

/// `reading_minutes` del provider: zero parole, zero minuti.
function readingMinutes(words: number): number {
  return words === 0 ? 0 : Math.ceil(words / WPM);
}

/// Le estensioni che il finto conta sul sorgente: la prosa e il testo.
const PROSE = /\.(md|markdown|txt)$/i;

/// I file che non sono testo, come li riconosce il provider dal nome
/// (`media::mime_of` di un tipo binario).
const BINARY = /\.(pdf|png|jpe?g|gif|webp|avif|bmp|tiff?|heic|svgz|mp3|ogg|wav|flac|mp4|webm|mov|zip|cr3|cr2|nef|arw|dng)$/i;

/// Come il finto conterà `doc`: sul sorgente, «non è testo», o niente.
export function statsKind(doc: string): "prose" | "binary" | "silent" {
  if (PROSE.test(doc)) return "prose";
  if (BINARY.test(doc)) return "binary";
  return "silent";
}

/// I testi di ogni selezione con dentro qualcosa: un cursore senza testo non
/// è una selezione da contare.
function selectedTexts(set: SelectionSet | null): string[] {
  if (set === null) return [];
  const all = [set.value.primary, ...set.value.secondary];
  return all.map((part) => part.text).filter((text) => text !== "");
}

/// Le frasi dei cataloghi del provider (`stats::catalog`), nelle due lingue.
const PHRASES = {
  it: {
    doc: (s: TextStats) => `Parole: ${s.words} · Caratteri: ${s.chars}`,
    selection: (s: TextStats) => `Selezione — parole: ${s.words} · caratteri: ${s.chars}`,
    selections: (n: number, s: TextStats) => `Selezione (${n} punti) — parole: ${s.words} · caratteri: ${s.chars}`,
    reading: (minutes: number) => `~${minutes} min di lettura`,
    notText: "Questo file non è testo: non ci sono parole da contare.",
    unreadable: "Questo documento non si apre.",
  },
  en: {
    doc: (s: TextStats) => `Words: ${s.words} · Characters: ${s.chars}`,
    selection: (s: TextStats) => `Selection — words: ${s.words} · characters: ${s.chars}`,
    selections: (n: number, s: TextStats) => `Selection (${n} spots) — words: ${s.words} · characters: ${s.chars}`,
    reading: (minutes: number) => `~${minutes} min read`,
    notText: "This file is not text: there are no words to count.",
    unreadable: "This document can't be opened.",
  },
} as const;

const row = (texts: readonly string[]): UiNode => ({
  node: "stack",
  dir: "row",
  gap: 12,
  children: texts.map((content) => ({ node: "text", content })),
});

/// L'albero della view `stats` per il contesto `context`, con `source` il
/// testo della nota davanti (`false` = non si legge, `null` = non si conta sul
/// sorgente). Senza nota la barra tace, come quella vera (IMP-107).
export function statsTree(context: ViewContext | null, source: string | false | null, language: "it" | "en"): UiNode {
  const doc = context?.doc ?? null;
  if (doc === null) return row([]);
  const say = PHRASES[language];
  const kind = statsKind(doc);
  if (kind === "binary") return { ...row([say.notText]), key: "not_text" };
  if (source === false) return { ...row([say.unreadable]), key: "unreadable" };
  if (kind === "silent" || source === null) return row([]);
  const counted = countText(source);
  const lines = [say.doc(counted)];
  if (context!.mode === "reading") {
    lines.push(say.reading(Math.max(1, readingMinutes(counted.words))));
  } else {
    const pieces = selectedTexts(context!.selections).map(countText);
    const total = pieces.reduce((sum, part) => ({ words: sum.words + part.words, chars: sum.chars + part.chars }), { words: 0, chars: 0 });
    if (pieces.length === 1) lines.push(say.selection(total));
    else if (pieces.length > 1) lines.push(say.selections(pieces.length, total));
  }
  return row(lines);
}
