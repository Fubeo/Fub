// La barra destra di immagini, audio e video: «Dettagli» e «Nelle note»,
// come le schede `img-info` e `img-dove` del simulatore (`imgBoxBody`,
// `avBoxBody`). La superficie dice cosa sa del file (`MediaFacts`) quando lo
// sa; i riquadri si ridisegnano a ogni novità e a ogni cambio di lingua.
import { onLanguage, resolvedLanguage, t, type Key } from "../../i18n/strings";
import { FORMAT_ICON, formatKindOf } from "../../ui/format-kind";
import { iconEl } from "../../ui/icons";
import { openLifetime } from "../../ui/lifetime";
import type { SurfacePanel, SurfacePanels } from "../core/registry";
import type { ShotData } from "./exif";
import { formatBytes } from "./media-types";

export const MEDIA_INFO_PANEL_ID = "media.info";
export const MEDIA_NOTES_PANEL_ID = "media.notes";

/// Ciò che la superficie sa del file mostrato.
export interface MediaFacts {
  readonly kind: "image" | "audio" | "video";
  /// Il nome breve del formato: `JPEG`, `MP4`.
  readonly format: string;
  readonly bytes: number;
  readonly width?: number | null;
  readonly height?: number | null;
  /// La durata in secondi, per audio e video, quando il lettore la sa.
  readonly duration?: number | null;
  /// I dati di scatto di una foto; `null` se il file non ne porta.
  readonly shot?: ShotData | null;
  /// Il file non si mostra: si dice ciò che si sa dalla porta e basta.
  readonly failed?: boolean;
}

/// Una nota che mostra o cita il file.
export interface MediaCiter {
  readonly source: string;
  readonly title: string;
  readonly context: string | null;
}

/// Le note che citano il file: la domanda `backlinks` dell'indice, e
/// l'avviso quando dei link cambiano (`null`: non si sa quali).
export interface MediaNotesPort {
  citing(doc: string): Promise<readonly MediaCiter[]>;
  open(doc: string): void;
  watch(changed: (docs: readonly string[] | null) => void): () => void;
}

export interface MediaPanelsSource {
  readonly documentId: string;
  facts(): MediaFacts | null;
  onFacts(listener: () => void): () => void;
  readonly notes?: MediaNotesPort;
}

export function createMediaPanels(source: MediaPanelsSource): SurfacePanels {
  const infoPanel: SurfacePanel = {
    id: MEDIA_INFO_PANEL_ID,
    title: () => t("media.side.info"),
    icon: "properties",
    mount(host) {
      const boxLife = openLifetime();
      host.classList.add("imv-side");
      const paint = (): void => paintInfo(host, source.documentId, source.facts());
      boxLife.add(source.onFacts(paint));
      boxLife.add(onLanguage(paint));
      paint();
      return () => {
        boxLife.close();
        host.classList.remove("imv-side");
        host.replaceChildren();
      };
    },
  };

  const notesPanel: SurfacePanel = {
    id: MEDIA_NOTES_PANEL_ID,
    title: () => t("media.side.notes"),
    icon: "link",
    mount(host) {
      const boxLife = openLifetime();
      host.classList.add("imv-side");
      let citers: readonly MediaCiter[] | null = null;
      let asked = 0;
      const paint = (): void => paintNotes(host, source, citers);
      const ask = (): void => {
        if (!source.notes) return;
        const mine = ++asked;
        source.notes.citing(source.documentId).then(
          (found) => {
            if (mine !== asked || boxLife.closed) return;
            citers = found;
            paint();
          },
          () => {
            if (mine !== asked || boxLife.closed) return;
            citers = [];
            paint();
          },
        );
      };
      if (source.notes) {
        boxLife.add(
          // Una nota che comincia a citare il file è lei a cambiare, non
          // il file: a ogni cambio di link si richiede.
          source.notes.watch(() => ask()),
        );
      }
      boxLife.add(onLanguage(paint));
      boxLife.listen(host, "click", (event) => {
        const row = (event.target as Element | null)?.closest<HTMLElement>("[data-source]");
        if (row?.dataset.source) source.notes?.open(row.dataset.source);
      });
      boxLife.listen(host, "keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const row = (event.target as Element | null)?.closest<HTMLElement>("[data-source]");
        if (!row?.dataset.source) return;
        event.preventDefault();
        source.notes?.open(row.dataset.source);
      });
      paint();
      ask();
      return () => {
        asked++;
        boxLife.close();
        host.classList.remove("imv-side");
        host.replaceChildren();
      };
    },
  };

  const all: readonly SurfacePanel[] = [infoPanel, notesPanel];
  return {
    list: () => all,
    subscribe: () => () => {},
    onShow: () => () => {},
    // «Nelle note» dice degli allegati ciò che i backlink dicono delle note.
    covers: ["backlinks"],
  };
}

/// Il riquadro «Dettagli»: File, e per una foto Scatto.
export function paintInfo(host: HTMLElement, documentId: string, facts: MediaFacts | null): void {
  setBoxCount(host, null);
  if (!facts) {
    host.replaceChildren(empty("img-info-0", t("media.side.loading"), t("media.side.loading_help")));
    return;
  }
  const out: HTMLElement[] = [sub("file", t("media.side.file"))];
  out.push(kv("f", t("media.side.format"), facts.format));
  if (facts.kind !== "image" && facts.duration && Number.isFinite(facts.duration)) {
    out.push(kv("dur", t("media.side.duration"), clock(facts.duration)));
  }
  if (facts.width && facts.height) {
    out.push(kv("m", t("media.side.size"), measures(facts)));
  }
  out.push(kv("p", t("media.side.weight"), formatBytes(facts.bytes)));
  out.push(kv("c", t("media.side.folder"), folderOf(documentId)));
  // Una foto che non si mostra resta col solo File, come nel simulatore;
  // un lettore che non decodifica lo dice sotto.
  if (facts.failed) {
    if (facts.kind !== "image") out.push(note(t("media.side.failed_player")));
  } else if (facts.kind === "image") {
    out.push(sub("scatto", t("media.side.shot")));
    const rows = shotRows(facts.shot ?? null);
    if (rows.length === 0) out.push(empty("img-info-noexif", t("media.side.no_shot"), t("media.side.no_shot_help")));
    else rows.forEach(([key, value], i) => out.push(kv(`e${i}`, t(key), value)));
  }
  host.replaceChildren(...out);
}

function paintNotes(host: HTMLElement, source: MediaPanelsSource, citers: readonly MediaCiter[] | null): void {
  if (!source.notes) {
    setBoxCount(host, null);
    host.replaceChildren(empty("img-dove-0", t("media.side.notes_off"), t("media.side.notes_off_help")));
    return;
  }
  if (citers === null) {
    setBoxCount(host, null);
    host.replaceChildren(empty("img-dove-0", t("media.side.loading"), t("media.side.notes_loading_help")));
    return;
  }
  setBoxCount(host, citers.length);
  if (citers.length === 0) {
    const help = document.createElement("span");
    const image = source.facts()?.kind !== "audio" && source.facts()?.kind !== "video";
    const [before, after] = t(image ? "media.side.notes_none_help" : "media.side.notes_none_help_av", { link: "\u0000" }).split("\u0000");
    const code = document.createElement("code");
    code.textContent = `![[${nameOf(source.documentId)}]]`;
    help.append(before ?? "", code, after ?? "");
    host.replaceChildren(empty("img-dove-0", t("media.side.notes_none"), help));
    return;
  }
  host.replaceChildren(
    ...citers.map((citer) => {
      const row = document.createElement("div");
      row.className = "tree-row two";
      row.dataset.k = `img-dove-${citer.source}`;
      row.dataset.source = citer.source;
      row.setAttribute("role", "link");
      row.tabIndex = 0;
      const icon = document.createElement("span");
      icon.className = "row-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.append(iconEl(FORMAT_ICON[formatKindOf(citer.source) ?? "note"]) ?? "");
      const two = document.createElement("span");
      two.className = "row-two";
      const title = document.createElement("b");
      title.textContent = citer.title;
      const small = document.createElement("small");
      small.textContent = citer.context?.trim() || t("media.side.in_text");
      two.append(title, small);
      row.append(icon, two);
      return row;
    }),
  );
}

type ShotRow = readonly [Key, string];

/// Le righe di «Scatto», nell'ordine del simulatore.
export function shotRows(shot: ShotData | null): readonly ShotRow[] {
  if (!shot) return [];
  const rows: ShotRow[] = [];
  const camera = cameraName(shot.make, shot.model);
  if (camera) rows.push(["media.side.camera", camera]);
  if (shot.lens) rows.push(["media.side.lens", shot.lens]);
  const exposure = [
    shot.fNumber ? `f/${decimal(shot.fNumber, 1)}` : "",
    shot.exposure ? exposureTime(shot.exposure) : "",
    shot.iso ? `ISO ${shot.iso}` : "",
  ].filter(Boolean);
  if (exposure.length > 0) rows.push(["media.side.exposure", exposure.join(" · ")]);
  const taken = shot.taken ? takenAt(shot.taken) : null;
  if (taken) rows.push(["media.side.taken", taken]);
  if (shot.artist) rows.push(["media.side.author", shot.artist]);
  return rows;
}

/// «Fujifilm X-T5»: la marca una volta sola, anche quando il modello la ripete.
function cameraName(make: string | undefined, model: string | undefined): string {
  if (!model) return make ?? "";
  if (!make) return model;
  const brand = make.split(/\s+/)[0]!.toLowerCase();
  return model.toLowerCase().startsWith(brand) ? model : `${make} ${model}`;
}

function exposureTime([num, den]: readonly [number, number]): string {
  const seconds = num / den;
  if (seconds >= 1) return `${decimal(seconds, 1)} s`;
  return `1/${Math.round(den / num)} s`;
}

function takenAt(raw: string): string | null {
  const match = /^(\d{4}):(\d{2}):(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(raw);
  if (!match) return raw;
  const [, y, mo, d, h, mi] = match;
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h ?? 0), Number(mi ?? 0));
  if (Number.isNaN(date.getTime()) || Number(y) < 1900) return null;
  return new Intl.DateTimeFormat(language(), h ? { dateStyle: "long", timeStyle: "short" } : { dateStyle: "long" }).format(date);
}

function measures(facts: MediaFacts): string {
  const w = facts.width!, h = facts.height!;
  if (facts.kind === "image") return t("media.side.size_image", { w, h, mp: decimal((w * h) / 1e6, 1) });
  return t("media.side.size_video", { w, h });
}

/// `1:05`, `1:02:05`: come il lettore.
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
}

function decimal(value: number, digits: number): string {
  return new Intl.NumberFormat(language(), { maximumFractionDigits: digits, useGrouping: false }).format(value);
}

function language(): string {
  return resolvedLanguage();
}

function folderOf(documentId: string): string {
  const parts = documentId.split("/").filter(Boolean);
  parts.pop();
  return parts.length > 0 ? parts.join(" › ") : t("media.side.vault");
}

function nameOf(documentId: string): string {
  return documentId.slice(documentId.lastIndexOf("/") + 1);
}

function sub(key: string, label: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "sub";
  el.dataset.k = `img-info-h-${key}`;
  el.textContent = label;
  return el;
}

function kv(key: string, name: string, value: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "tree-row quiet xl-kv imv-kv";
  row.dataset.k = `img-info-${key}`;
  const a = document.createElement("span");
  a.className = "row-name";
  a.textContent = name;
  const b = document.createElement("span");
  b.className = "row-count";
  b.textContent = value;
  row.append(a, b);
  return row;
}

function empty(key: string, title: string, help: string | HTMLElement): HTMLElement {
  const box = document.createElement("div");
  box.className = "vuoto";
  box.dataset.k = key;
  const b = document.createElement("b");
  b.textContent = title;
  box.append(b, help);
  return box;
}

function note(text: string): HTMLElement {
  const p = document.createElement("p");
  p.className = "imv-side-note";
  p.textContent = text;
  return p;
}

function setBoxCount(host: HTMLElement, count: number | null): void {
  const badge = host.closest(".box")?.querySelector<HTMLElement>(":scope > .box-h > .box-n");
  if (badge) badge.textContent = count && count > 0 ? String(count) : "";
}
