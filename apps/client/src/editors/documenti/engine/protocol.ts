// Protocollo tipato fra finestra e worker del motore documenti (Piano 7 T17).

export interface DocOpenOptions {
  readonly nowMs?: number;
  readonly tzOffsetMin?: number;
  readonly seed?: number;
  readonly lang?: string;
}

export interface DocSelection {
  readonly anchor: number;
  readonly head: number;
}

export interface DocDisplayOp {
  readonly kind: "text" | "rect" | "line" | "image" | "ink";
  readonly x: number;
  readonly y: number;
  readonly w?: number;
  readonly h?: number;
  readonly text?: string;
}

export interface DocDisplayList {
  readonly page: number;
  readonly widthPt: number;
  readonly heightPt: number;
  readonly ops: readonly DocDisplayOp[];
}

export interface DocHitResult {
  readonly pos: number;
  readonly line: number;
}

export interface DocCaretRect {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly height: number;
}

export interface DocFontNeed {
  readonly family: string;
  readonly bold: boolean;
  readonly italic: boolean;
}

export type DocWorkerErrorCode =
  | "unknown_command"
  | "closed"
  | "invalid_doc"
  | "wasm_trap"
  | "load_failed"
  | "internal";

export interface DocWorkerError {
  readonly code: DocWorkerErrorCode;
  readonly message: string;
}

export type DocWorkerRequest =
  | { readonly type: "open"; readonly bytes: Uint8Array; readonly options: DocOpenOptions }
  | { readonly type: "addFont"; readonly family: string; readonly bold: boolean; readonly italic: boolean; readonly bytes: Uint8Array }
  | { readonly type: "cmd"; readonly docId: number; readonly paneId: string; readonly selection: DocSelection; readonly command: string; readonly args?: unknown }
  | { readonly type: "display"; readonly docId: number; readonly page: number }
  | { readonly type: "hit"; readonly docId: number; readonly page: number; readonly x: number; readonly y: number }
  | { readonly type: "caret"; readonly docId: number; readonly pos: number }
  | { readonly type: "serialize"; readonly docId: number }
  | { readonly type: "fontsNeeded"; readonly docId: number }
  | { readonly type: "close"; readonly docId: number };

export type DocWorkerResult =
  | { readonly type: "open"; readonly docId: number; readonly pageCount: number; readonly textLength: number }
  | { readonly type: "addFont"; readonly accepted: boolean }
  | { readonly type: "cmd"; readonly pageCount: number; readonly selection: DocSelection; readonly dirtyPages: readonly number[] }
  | { readonly type: "display"; readonly list: DocDisplayList }
  | { readonly type: "hit"; readonly hit: DocHitResult }
  | { readonly type: "caret"; readonly rect: DocCaretRect }
  | { readonly type: "serialize"; readonly bytes: Uint8Array; readonly elapsedMs: number }
  | { readonly type: "fontsNeeded"; readonly fonts: readonly DocFontNeed[] }
  | { readonly type: "close"; readonly closed: boolean };

export interface DocWorkerEnvelope {
  readonly id: number;
  readonly seq: number;
  readonly request: DocWorkerRequest;
}

export type DocWorkerReply =
  | { readonly id: number; readonly seq: number; readonly ok: true; readonly result: DocWorkerResult }
  | { readonly id: number; readonly seq: number; readonly ok: false; readonly error: DocWorkerError };

export interface DocWorkerPort {
  post(envelope: DocWorkerEnvelope, transfer?: Transferable[]): void;
  onMessage(handler: (reply: DocWorkerReply) => void): () => void;
  onError(handler: (error: Error) => void): () => void;
  terminate(): void;
}
