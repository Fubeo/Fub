// I finti del lanciatore per i suoi test (`launcher.test.ts`): il mondo che
// i test leggono e scrivono e i moduli che sostituiscono, in un modulo senza
// import, così le fabbriche di `vi.mock` lo caricano senza giri.

/// Ciò che i finti registrano e ciò che rispondono: i test lo azzerano in
/// `beforeEach` e lo leggono.
export const world = {
  answer: null as unknown as (mode: string, text: string) => unknown,
  asked: [] as [string, string][],
  log: [] as string[],
  notices: [] as { text: string; tone: string }[],
  split: "p1" as string | null,
  created: "Nuova.md" as string | null,
  /// Le note che il nome cercato trova: un nome già preso.
  named: [] as string[],
  /// Che cosa si è chiesto all'indice dei nomi.
  namedAsked: [] as string[],
  openFails: false,
  /// Ciò che fa il documento aperto, oltre a dirlo: prende il fuoco, per esempio.
  opened: null as ((doc: string) => void) | null,
  languageListeners: new Set<() => void>(),
  render: null as unknown as (doc: string) => Promise<{ html: string; parts: [] }>,
  rendered: [] as string[],
  /// L'ultima modifica di una nota, come la dà l'anagrafe.
  modified: null as unknown as (doc: string) => Promise<number | null>,
  /// Le note di cui si è chiesta la data, in ordine.
  dated: [] as string[],
  /// Quante volte il lanciatore ha dimenticato i file letti (e li rilegge).
  forgot: 0,
  /// Quante volte li ha riletti tenendo quelli di prima.
  reread: 0,
};

/// Le fabbriche dei moduli finti, per percorso come lo scrive `launcher.test.ts`.
export const factories: Record<string, () => unknown> = {
  "./sources": () => ({
  TEMPLATE_COMMAND: "note.from_template",
  answersAtOnce: (mode: string) => mode === "commands" || mode === "line" || mode === "blocks" || mode === "help",
  selectable: (row: { kind: string }) => row.kind !== "group",
  prefetchFiles: () => {
    world.forgot += 1;
  },
  rereadFiles: () => {
    world.reread += 1;
  },
  listing: (mode: string, text: string) => {
    world.asked.push([mode, text]);
    return world.answer(mode, text);
  },
}),
  // Le parole sono le chiavi, con gli argomenti accanto.
  "../../../i18n/strings": () => ({
  t: (key: string, args?: Record<string, unknown>) => (args ? `${key} ${JSON.stringify(args)}` : key),
  plural: (count: number, one: string, other: string, args: Record<string, unknown> = {}) =>
    `${count === 1 ? one : other} ${JSON.stringify({ count, n: count, ...args })}`,
  onLanguage: (listener: () => void) => {
    world.languageListeners.add(listener);
    return () => world.languageListeners.delete(listener);
  },
}),
  "../../../ui/icons": () => ({
  iconEl: (name: string) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.dataset.icon = name;
    return svg;
  },
}),
  "../../../ui/notify": () => ({
  notify: (text: string, tone = "info") => world.notices.push({ text, tone }),
}),
  // La resa dell'anteprima: la decide il test, nota per nota.
  "../../../host/query": () => ({
  renderPreview: (doc: string) => {
    world.rendered.push(doc);
    return world.render(doc);
  },
  notesByName: async (text: string) => {
    world.namedAsked.push(text);
    return world.named;
  },
  settings: async () => [],
}),
  // La data dell'anteprima: anche questa la decide il test.
  "../../../state/note-facts": () => ({
  modifiedFromEntries: (doc: string) => {
    world.dated.push(doc);
    return world.modified(doc);
  },
}),
  "../../../ui/when": () => ({
  relativeTime: (when: number) => `alle ${when}`,
}),
  "../../../host/ipc": () => ({
  api: {
    invokeCommand: async (id: string, args: unknown) => {
      world.log.push(`invoke ${id} ${JSON.stringify(args)}`);
      return { notify: "fatto", effect: { kind: "navigate", doc: "Da modello.md" }, undo: null };
    },
    setSetting: async (key: string, value: unknown) => {
      world.log.push(`setSetting ${key} ${JSON.stringify(value)}`);
    },
  },
}),
  "../../../state/document-controller": () => ({
  openDocument: async (doc: string) => { if (world.openFails) throw new Error("disco pieno"); world.log.push(`open ${doc}`); world.opened?.(doc); return true; },
  openDocumentAside: async (doc: string) => {
    world.log.push("split p0 row");
    if (world.openFails) { world.log.push(`close pane ${world.split ?? "p1"}`); throw new Error("disco pieno"); }
    world.log.push(`open ${doc}`);
    return true;
  },
  reveal: async (doc: string, location: { span: { start: number; end: number } }) => { world.log.push(`reveal ${doc} ${location.span.start}`); },
  focusEditor: () => world.log.push("focus editor"),
  copyNoteLinks: async (docs: string[]) => { world.log.push(`copy links ${docs.join(",")}`); },
  peekDocument: async (doc: string) => { world.log.push(`peek ${doc}`); },
}),
  "../../../state/leave-pane": () => ({ leavesFor: () => true }),
  "../../../state/organization": () => ({
  setPinned: async (doc: string, pinned: boolean) => {
    world.log.push(`pin ${doc} ${pinned}`);
  },
}),
  "../../../panels/explorer-rows": () => ({ pickMoveFolders: async (docs: string[]) => world.log.push(`move ${docs.join(",")}`) }),
  "../../../state/people": () => ({
  createPerson: async (name: string) => {
    world.log.push(`person ${name}`);
    return world.created;
  },
}),
  "../../../state/document-windows": () => ({
  openCurrentInNewWindow: async (doc: string) => {
    world.log.push(`window ${doc}`);
  },
}),
  "../../../state/layout": () => ({
  layout: { focus: "p0" },
  split: (id: string, direction: string) => {
    world.log.push(`split ${id} ${direction}`);
    return world.split;
  },
  closePane: (id: string) => world.log.push(`close pane ${id}`),
}),
  "../../../state/palette-host": () => ({
  paletteHost: {
    notify: (text: string) => world.log.push(`host notify ${text}`),
    onEffect: async (effect: { kind: string }) => {
      world.log.push(`effect ${effect.kind}`);
    },
  },
}),
  "../../../state/recent": () => ({
  rememberSearch: (text: string) => world.log.push(`remember search ${text}`),
}),
  "../../../state/vault": () => ({
  createNote: async (name?: string, folder?: string) => {
    world.log.push(`create ${name} in ${folder ?? "-"}`);
    return world.created;
  },
}),
  "../../../state/command-memory": () => ({
  rememberCommand: (id: string) => world.log.push(`remember command ${id}`),
}),
  "../../../ui/palette": () => ({
  startCommand: (entry: { id: string }) => world.log.push(`start ${entry.id}`),
  scopeLabel: () => "legge · una nota",
}),
};
