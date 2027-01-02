/**
 * Typed text operations shared by the editor and document transport.
 *
 * Positions are CodeMirror's normalized UTF-16 offsets. This module deliberately
 * has no knowledge of CodeMirror, the DOM, or the history implementation.
 */

export type TextOffset = number;

/// Il testo coi terminatori di riga ridotti a `\n`: lo spazio in cui si
/// contano gli offset di un'operazione. Senza un `\r` il testo resta quello:
/// un testo grande non si ripassa tutto per niente.
export function lineFeeds(text: string): string {
  return text.indexOf("\r") < 0 ? text : text.replace(/\r\n?/g, "\n");
}

export interface TextEdit {
  readonly from: TextOffset;
  readonly to: TextOffset;
  readonly deleted: string;
  readonly inserted: string;
}

export interface TextOperation {
  readonly beforeLength: number;
  readonly afterLength: number;
  readonly edits: readonly TextEdit[];
}

function operationShapeError(operation: TextOperation): string | null {
  if (!operation || typeof operation !== "object") return "operazione assente";
  if (!Number.isInteger(operation.beforeLength) || !Number.isFinite(operation.beforeLength) || operation.beforeLength < 0) {
    return "beforeLength non valido";
  }
  if (!Number.isInteger(operation.afterLength) || !Number.isFinite(operation.afterLength) || operation.afterLength < 0) {
    return "afterLength non valido";
  }
  if (!Array.isArray(operation.edits)) return "lista modifiche non valida";

  let previousTo = 0;
  let delta = 0;
  for (let index = 0; index < operation.edits.length; index += 1) {
    const edit = operation.edits[index];
    if (!edit || typeof edit !== "object") return `modifica non valida alla posizione ${index}`;
    if (typeof edit.deleted !== "string" || typeof edit.inserted !== "string") {
      return `testo non valido alla modifica ${index}`;
    }
    if (
      !Number.isInteger(edit.from) ||
      !Number.isFinite(edit.from) ||
      !Number.isInteger(edit.to) ||
      !Number.isFinite(edit.to) ||
      edit.from < 0 ||
      edit.to < edit.from
    ) {
      return `intervallo non valido alla modifica ${index}`;
    }
    if (edit.to > operation.beforeLength || edit.from < previousTo) {
      return `intervalli sovrapposti alla modifica ${index}`;
    }
    if (edit.deleted.length !== edit.to - edit.from) {
      return `preimmagine incoerente alla modifica ${index}`;
    }
    previousTo = edit.to;
    delta += edit.inserted.length - edit.deleted.length;
  }

  if (operation.beforeLength + delta !== operation.afterLength) {
    return "afterLength non corrisponde alle modifiche";
  }
  return null;
}

/** Returns a shape error, or `null` for a well-formed operation. */
export function validateOperation(operation: TextOperation): string | null {
  return operationShapeError(operation);
}

/** Applies an operation, checking dimensions and every deleted preimage. */
export function applyOperation(text: string, operation: TextOperation): string {
  const shapeError = operationShapeError(operation);
  if (shapeError) throw new Error(shapeError);
  if (text.length !== operation.beforeLength) {
    throw new Error("la lunghezza del testo non corrisponde all'operazione");
  }

  const chunks: string[] = [];
  let cursor = 0;
  for (const edit of operation.edits) {
    if (text.slice(edit.from, edit.to) !== edit.deleted) {
      throw new Error("preimmagine non valida");
    }
    chunks.push(text.slice(cursor, edit.from), edit.inserted);
    cursor = edit.to;
  }
  chunks.push(text.slice(cursor));
  return chunks.join("");
}

/** Non-throwing operation application for guarded editor boundaries. */
export function tryApplyOperation(
  text: string,
  operation: TextOperation,
): { readonly kind: "applied"; readonly text: string } | { readonly kind: "invalid"; readonly reason: string } {
  try {
    return { kind: "applied", text: applyOperation(text, operation) };
  } catch (error) {
    return { kind: "invalid", reason: error instanceof Error ? error.message : "operazione non valida" };
  }
}

/** The inverse action, expressed in the document produced by `operation`. */
export function invertOperation(operation: TextOperation): TextOperation {
  const shapeError = operationShapeError(operation);
  if (shapeError) throw new Error(shapeError);
  const edits: TextEdit[] = [];
  let delta = 0;
  for (const edit of operation.edits) {
    const from = edit.from + delta;
    edits.push({
      from,
      to: from + edit.inserted.length,
      deleted: edit.inserted,
      inserted: edit.deleted,
    });
    delta += edit.inserted.length - edit.deleted.length;
  }
  return {
    beforeLength: operation.afterLength,
    afterLength: operation.beforeLength,
    edits,
  };
}

/** The smallest block compared at once while looking for common ends: below it, unit by unit. */
const COMMON_BLOCK = 1024;

/**
 * The lengths of the common prefix and of the common suffix of `a` and `b`, in UTF-16 units. The suffix never
 * overlaps the prefix. Blocks that double while they are equal, then halve around the first difference, then unit by
 * unit: two texts of millions of units that differ in one place cost a few dozen native comparisons. With blocks of
 * a fixed size a drawing of 50 000 elements (5 MB of text) paid thousands of them at every stroke.
 */
export function commonEnds(a: string, b: string): [prefix: number, suffix: number] {
  const minimum = Math.min(a.length, b.length);
  const prefix = commonRun(
    minimum,
    (from, to) => a.slice(from, to) === b.slice(from, to),
    (at) => a.charCodeAt(at) === b.charCodeAt(at),
  );
  const suffix = commonRun(
    minimum - prefix,
    (from, to) => a.slice(a.length - to, a.length - from) === b.slice(b.length - to, b.length - from),
    (at) => a.charCodeAt(a.length - 1 - at) === b.charCodeAt(b.length - 1 - at),
  );
  return [prefix, suffix];
}

/**
 * How many units, up to `limit`, are equal from the start, counting with `same(from, to)` (the units in
 * `[from, to)` are equal) and `sameAt(at)` (the unit `at` is).
 */
function commonRun(limit: number, same: (from: number, to: number) => boolean, sameAt: (at: number) => boolean): number {
  let done = 0;
  let size = Math.min(COMMON_BLOCK, limit);
  // Up: blocks that double while they are equal.
  while (size > 0 && same(done, done + size)) {
    done += size;
    size = Math.min(size * 2, limit - done);
  }
  // Down: the first difference lies in `[done, done + size)`; halve around it.
  while (size > COMMON_BLOCK) {
    const half = size >> 1;
    if (same(done, done + half)) {
      done += half;
      size -= half;
    } else {
      size = half;
    }
  }
  while (done < limit && sameAt(done)) done += 1;
  return done;
}

/** A single prefix/suffix patch for a full-text synchronization. */
export function operationFromText(before: string, after: string): TextOperation {
  if (before === after) return { beforeLength: before.length, afterLength: before.length, edits: [] };
  const [prefix, suffix] = commonEnds(before, after);

  const edit: TextEdit = {
    from: prefix,
    to: before.length - suffix,
    deleted: before.slice(prefix, before.length - suffix),
    inserted: after.slice(prefix, after.length - suffix),
  };
  return {
    beforeLength: before.length,
    afterLength: after.length,
    edits: [edit],
  };
}

/** Transform disjoint edits on a shared preimage. An overlap is a recoverable conflict. */
export function transformPair(local: TextOperation, remote: TextOperation): [TextOperation, TextOperation] | null {
  if (local.beforeLength !== remote.beforeLength) return null;
  const shift = (edit: TextEdit, other: readonly TextEdit[]): TextEdit | null => {
    let delta = 0;
    for (const change of other) {
      // Adjacent edits are independent; coincident insertions have no stable order.
      if (change.from === change.to && edit.from === edit.to && change.from === edit.from) return null;
      if (change.to <= edit.from && !(change.from === change.to && change.from === edit.from)) {
        delta += change.inserted.length - change.deleted.length;
      } else if (change.from >= edit.to && !(edit.from === edit.to && change.from === edit.from)) {
        continue;
      } else {
        return null;
      }
    }
    return { ...edit, from: edit.from + delta, to: edit.to + delta };
  };
  const shiftAll = (source: TextOperation, other: TextOperation): TextOperation | null => {
    const edits: TextEdit[] = [];
    for (const edit of source.edits) {
      const mapped = shift(edit, other.edits);
      if (!mapped) return null;
      edits.push(mapped);
    }
    return { beforeLength: other.afterLength, afterLength: other.afterLength + source.afterLength - source.beforeLength, edits };
  };
  const left = shiftAll(local, remote);
  const right = shiftAll(remote, local);
  return left && right && !validateOperation(left) && !validateOperation(right) ? [left, right] : null;
}

/**
 * Rebases the change of a surface that fell behind onto the authoritative
 * text. The operation carries its own preimage, so inverting it on the
 * surface's text gives back the text the surface started from; what it missed
 * is the step from there to the authoritative text. Disjoint changes compose,
 * and `null` means they touch: then the authoritative text wins.
 *
 * Returns the merged text in the surface's line separator, the rebased
 * operation (preimage: the normalized authoritative text) and the catch-up
 * operation that brings the surface there (preimage: its normalized text).
 *
 * Two disjoint changes of a structured text (a drawing, a board) can still
 * compose into one nobody can read: `reads` says whether the merged text holds,
 * and a text it refuses gives `null`, like changes that touch.
 */
export function rebaseStaleChange(
  authoritative: string,
  change: { readonly text: string; readonly operation: TextOperation },
  reads?: (merged: string) => boolean,
): { readonly text: string; readonly operation: TextOperation; readonly catchUp: TextOperation } | null {
  const surface = change.text.replace(/\r\n?/g, "\n");
  const target = authoritative.replace(/\r\n?/g, "\n");
  if (validateOperation(change.operation)) return null;
  const started = tryApplyOperation(surface, invertOperation(change.operation));
  if (started.kind !== "applied") return null;
  const pair = transformPair(change.operation, operationFromText(started.text, target));
  if (!pair) return null;
  const merged = tryApplyOperation(target, pair[0]);
  const caughtUp = tryApplyOperation(surface, pair[1]);
  if (merged.kind !== "applied" || caughtUp.kind !== "applied" || merged.text !== caughtUp.text) return null;
  if (reads !== undefined && !reads(merged.text)) return null;
  const crlf = change.text.includes("\r\n") || (!change.text.includes("\n") && authoritative.includes("\r\n"));
  return {
    text: crlf ? merged.text.replace(/\n/g, "\r\n") : merged.text,
    operation: pair[0],
    catchUp: pair[1],
  };
}

/** Who produced a local change: a keystroke, or the surface's own history. */
export type EditorChangeOrigin = "input" | "undo" | "redo";

/** A change a surface made to its document: the resulting text and the typed operation behind it. */
export interface EditorChange {
  readonly text: string;
  readonly operation: TextOperation;
  readonly origin: EditorChangeOrigin;
}

/**
 * What the document session pushes to a surface: the authoritative text, with
 * the operation when the surface can apply it instead of replacing the text.
 */
export interface DocumentUpdate {
  readonly text: string;
  readonly operation: TextOperation | null;
}
