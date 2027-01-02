// Da dove viene il titolo grande della testata (UX-413): dalla proprietà
// `title` del frontmatter, quando è un testo, altrimenti dal nome del file.
//
// Chi importa da Notion (o da Zotero, da Hugo) ha note col nome del file
// fatto per il file system e il titolo vero in `title:`. La testata mostra
// quello; cambiarlo riscrive `title:` e il file tiene il suo nome. La scheda e
// l'albero restano sul nome del file, che è ciò che identifica la nota.
import { EditorState } from "@codemirror/state";
import { lastEntry, plainNotText, propertyBlock, type PropertyBlock, type PropertyEntry } from "../properties";

/// La chiave del titolo nel frontmatter, quella di Obsidian, Hugo e Jekyll.
export const TITLE_KEY = "title";

/// La voce `title` che dà il titolo alla pagina, o `null` se il titolo resta
/// il nome del file: niente frontmatter, uno che non si legge, nessuna voce
/// `title`, un valore vuoto o che non è un testo (un elenco, un numero, un
/// sì/no, una data, una mappa, un rimando `*x`). La pagina di una cartella
/// (`X/_index.md`) chiama `folder`: il suo titolo resta il nome della
/// cartella, che cambiarlo rinomina.
export function titleEntry(block: PropertyBlock | null, folder = false): PropertyEntry | null {
  if (folder || !block || block.unreadable) return null;
  const entry = lastEntry(block.entries, TITLE_KEY);
  if (!entry || entry.items !== null) return null;
  const value = entry.value.trim();
  if (value === "") return null;
  if (!entry.quoted && (plainNotText(value) || /^[{*]/.test(value))) return null;
  return entry;
}

/// Il titolo che `title:` dà alla pagina, o `null`: vedi [`titleEntry`].
export function propertyTitle(block: PropertyBlock | null, folder = false): string | null {
  return titleEntry(block, folder)?.value.trim() ?? null;
}

/// Il titolo che `title:` dà a un testo senza editor (un'anteprima).
export function sourceTitle(text: string, folder = false): string | null {
  return propertyTitle(propertyBlock(EditorState.create({ doc: text })), folder);
}
