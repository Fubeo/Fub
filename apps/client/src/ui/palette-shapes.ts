// I campi della palette per i parametri che dichiarano una forma
// (`ParamShape` del contratto): cosa c'è dentro un testo, detto dal comando.
//
// - `note_in_folder`: il nome di una nota della cartella che un'impostazione
//   nomina (i modelli: UX-311). Il campo resta un testo libero, e sotto c'è
//   l'elenco delle note di quella cartella, per nome, filtrato mentre si
//   scrive: si sceglie con un clic o con le frecce e l'Invio. Una nota fuori
//   dalla cartella si scrive ancora per intero.
// - `properties`: un oggetto di proprietà (UX-511). Si chiede come righe nome
//   e valore; il testo grezzo (un oggetto JSON) è una scelta avanzata, chiusa
//   di serie.
//
// Una forma che la shell non conosce non arriva qui: il campo è il testo di
// sempre. Il valore che parte è sempre quello che il comando accettava già.
import type { ParamShape, ParamSpec } from "../host/contract";
import { t } from "../i18n/strings";
import { listStep } from "./list-step";
import { setTooltip } from "./tooltip";
import { composingKey } from "../kit/ime";

/// Le note che un campo `note_in_folder` propone: la cartella risolta
/// dall'impostazione (per dire dove si è cercato) e le note, già filtrate per
/// nome se c'è del testo.
export interface FolderNotes {
  folder: string;
  notes: string[];
}

export type NoteInFolder = Extract<ParamShape, { kind: "note_in_folder" }>;

/// Ciò che un campo con forma chiede a chi lo ospita.
export interface ShapeHost {
  /// Le note della cartella della forma; assente, la forma `note_in_folder`
  /// si disegna come testo semplice.
  listFolderNotes?(shape: NoteInFolder, text: string): Promise<FolderNotes>;
  /// La palette è ancora quella che ha aperto il campo? Una risposta tardiva
  /// non riscrive un campo che non c'è più.
  current(): boolean;
  /// Quanto aspettare dopo l'ultima battuta prima di chiedere.
  delayMs: number;
}

/// La lettura di un campo con forma al momento di «Applica»: il testo che il
/// comando riceve, o la frase che dice cosa correggere.
export type ShapedRead = { value: string } | { error: string };

export interface ShapedField {
  /// Ciò che va nel modulo al posto del campo: etichetta, campo e aiuto.
  readonly element: HTMLElement;
  /// Mette il valore che chi ha aperto il modulo sa già (lo stesso testo che
  /// il comando riceverebbe).
  fill(value: string): void;
  read(): ShapedRead;
  /// Ferma una domanda in attesa.
  stop(): void;
}

let fieldSerial = 0;

/// Il campo di un parametro con una forma che questa shell sa disegnare, o
/// `null` se va disegnato come sempre.
export function shapedField(param: ParamSpec, label: string, host: ShapeHost): ShapedField | null {
  const shape = param.kind.kind === "text" ? param.shape : undefined;
  if (shape?.kind === "note_in_folder" && host.listFolderNotes) {
    return notePicker(param, label, shape, host.listFolderNotes.bind(host), host);
  }
  if (shape?.kind === "properties") return propertyRows(param, label);
  return null;
}

/// Il contenitore di un campo con forma: non un `<label>`, che darebbe al
/// campo come nome tutto il testo dell'elenco o delle righe.
function frame(label: string): { element: HTMLElement; labelId: string } {
  const labelId = `palette-shape-${++fieldSerial}`;
  const element = document.createElement("div");
  element.className = "palette-field";
  element.setAttribute("role", "group");
  element.setAttribute("aria-labelledby", labelId);
  const name = document.createElement("span");
  name.className = "palette-label";
  name.id = labelId;
  name.textContent = label;
  element.appendChild(name);
  return { element, labelId };
}

function help(text: string): HTMLElement {
  const node = document.createElement("span");
  node.className = "palette-help";
  node.textContent = text;
  return node;
}

/// Il nome che si legge di una nota: il file senza cartella né estensione.
export function noteName(path: string): string {
  const file = path.slice(path.lastIndexOf("/") + 1);
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(0, dot) : file;
}

/// La sottocartella di una nota dentro `folder`, se c'è: «Libri» per
/// `Templates/Libri/Scheda.md`; vuota per una nota in cima alla cartella.
export function subfolderOf(path: string, folder: string): string {
  const dir = path.slice(0, Math.max(0, path.lastIndexOf("/")));
  if (dir === folder) return "";
  return folder && dir.startsWith(`${folder}/`) ? dir.slice(folder.length + 1) : dir;
}

function notePicker(
  param: ParamSpec,
  label: string,
  shape: NoteInFolder,
  ask: (shape: NoteInFolder, text: string) => Promise<FolderNotes>,
  host: ShapeHost,
): ShapedField {
  const { element, labelId } = frame(label);
  const listId = `${labelId}-list`;
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", listId);
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-labelledby", labelId);
  if (param.required) input.required = true;
  const list = document.createElement("ul");
  list.className = "palette-pick";
  list.id = listId;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-labelledby", labelId);
  element.append(input, list);
  if (param.description) element.appendChild(help(param.description));

  let notes: string[] = [];
  let active = -1;
  let asked = 0;
  let timer: number | undefined;

  const options = () => [...list.querySelectorAll<HTMLLIElement>('li[role="option"]')];
  const mark = () => {
    options().forEach((option, i) => {
      option.setAttribute("aria-selected", String(i === active));
    });
    if (active >= 0) {
      const option = options()[active]!;
      input.setAttribute("aria-activedescendant", option.id);
      option.scrollIntoView?.({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  };
  const choose = (path: string) => {
    input.value = path;
    active = notes.indexOf(path);
    mark();
    input.focus();
  };
  const draw = (answer: FolderNotes, text: string) => {
    notes = answer.notes;
    active = -1;
    list.replaceChildren(...notes.map((path, i) => {
      const option = document.createElement("li");
      option.id = `${listId}-${i}`;
      option.setAttribute("role", "option");
      option.dataset.value = path;
      const name = document.createElement("span");
      name.className = "palette-title";
      name.textContent = noteName(path);
      option.appendChild(name);
      const where = subfolderOf(path, answer.folder);
      if (where) {
        const place = document.createElement("span");
        place.className = "palette-desc";
        place.textContent = where;
        option.appendChild(place);
      }
      // Il fuoco resta nel campo: il clic sceglie, non lo ruba.
      option.addEventListener("mousedown", (event) => event.preventDefault());
      option.addEventListener("click", () => choose(path));
      return option;
    }));
    // Senza cartella (l'impostazione non si legge) non c'è niente da dire: il
    // campo è il testo di sempre.
    if (notes.length === 0 && answer.folder) {
      const empty = document.createElement("li");
      empty.className = "palette-empty";
      empty.textContent = text.trim()
        ? t("palette.pick.none", { folder: answer.folder })
        : t("palette.pick.empty", { folder: answer.folder });
      list.appendChild(empty);
    }
    mark();
  };
  const suggest = (text: string) => {
    const mine = ++asked;
    void ask(shape, text).then((answer) => {
      if (mine !== asked || !host.current() || !list.isConnected) return;
      draw(answer, text);
    }, () => undefined);
  };
  input.addEventListener("input", () => {
    // La proposta scelta con le frecce era del testo di prima: l'Invio dato
    // prima dell'elenco nuovo manda ciò che si è scritto.
    active = -1;
    mark();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = undefined;
      if (host.current() && list.isConnected) suggest(input.value);
    }, host.delayMs);
  });
  input.addEventListener("keydown", (event) => {
    if (composingKey(event)) return;
    const step = listStep(event);
    if (step !== 0 && notes.length > 0) {
      event.preventDefault();
      active = active < 0 ? (step > 0 ? 0 : notes.length - 1) : (active + step + notes.length) % notes.length;
      mark();
      return;
    }
    // L'Invio su una proposta la sceglie; senza proposta attiva manda il
    // modulo, come in ogni altro campo.
    if (event.key === "Enter" && active >= 0 && notes[active] !== undefined && input.value !== notes[active]) {
      event.preventDefault();
      choose(notes[active]!);
    }
  });
  // La prima domanda: a campo vuoto, i primi della cartella. Un valore già
  // noto (scritto da chi ha aperto il modulo) arriva dopo, e filtra.
  queueMicrotask(() => suggest(input.value));

  return {
    element,
    fill(value) {
      input.value = value;
    },
    read: () => ({ value: input.value }),
    stop() {
      window.clearTimeout(timer);
      timer = undefined;
      asked += 1;
    },
  };
}

function propertyRows(param: ParamSpec, label: string): ShapedField {
  const { element } = frame(label);
  if (param.description) element.appendChild(help(param.description));
  const rows = document.createElement("div");
  rows.className = "palette-props";
  const add = document.createElement("button");
  add.type = "button";
  add.className = "palette-props-add";
  add.textContent = t("palette.props.add");

  const row = (): HTMLElement => {
    const line = document.createElement("div");
    line.className = "palette-props-row";
    const name = document.createElement("input");
    name.type = "text";
    name.className = "palette-props-name";
    name.placeholder = t("palette.props.name");
    name.setAttribute("aria-label", t("palette.props.name_of"));
    const value = document.createElement("input");
    value.type = "text";
    value.className = "palette-props-value";
    value.placeholder = t("palette.props.value");
    value.setAttribute("aria-label", t("palette.props.value_of"));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "palette-props-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", t("palette.props.remove"));
    setTooltip(remove, t("palette.props.remove"));
    remove.addEventListener("click", () => {
      const next = (line.nextElementSibling ?? line.previousElementSibling)?.querySelector("input");
      line.remove();
      if (rows.childElementCount === 0) rows.appendChild(row());
      (next ?? rows.querySelector("input"))?.focus();
    });
    line.append(name, value, remove);
    return line;
  };
  rows.appendChild(row());
  add.addEventListener("click", () => {
    const line = row();
    rows.appendChild(line);
    line.querySelector("input")?.focus();
  });

  const raw = document.createElement("details");
  raw.className = "palette-props-raw";
  const summary = document.createElement("summary");
  summary.textContent = t("palette.props.raw");
  const area = document.createElement("textarea");
  area.rows = 3;
  area.spellcheck = false;
  area.setAttribute("aria-label", t("palette.props.raw"));
  const example = JSON.stringify({ [t("palette.props.example_name")]: t("palette.props.example_value") });
  raw.append(summary, area, help(t("palette.props.raw_help", { example })));
  element.append(rows, add, raw);

  return {
    element,
    // Un testo già pronto è il testo grezzo: lo si vede com'è, senza
    // indovinarne le righe.
    fill(value) {
      area.value = value;
      raw.open = value.trim() !== "";
    },
    read() {
      const pairs: [string, string][] = [];
      for (const line of rows.querySelectorAll<HTMLElement>(".palette-props-row")) {
        const name = line.querySelector<HTMLInputElement>(".palette-props-name")!.value.trim();
        const value = line.querySelector<HTMLInputElement>(".palette-props-value")!.value;
        if (!name && !value.trim()) continue;
        if (!name) return { error: t("palette.props.no_name", { value: value.trim() }) };
        if (pairs.some(([seen]) => seen === name)) return { error: t("palette.props.twice", { name }) };
        pairs.push([name, value]);
      }
      const text = area.value.trim();
      if (text && pairs.length > 0) return { error: t("palette.props.both") };
      if (text) return { value: text };
      return { value: pairs.length > 0 ? JSON.stringify(Object.fromEntries(pairs)) : "" };
    },
    stop() {},
  };
}
