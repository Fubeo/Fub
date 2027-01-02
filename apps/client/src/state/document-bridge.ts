import type { DocumentWindowRequest } from "../host/contract";
export type { DocumentWindowRequest } from "../host/contract";
import { operationFromText, transformPair, tryApplyOperation, validateOperation, type TextOperation } from "../editors/core/text-operation";
import { releaseSession } from "./card-writes";
import { documentSessions, type DocumentSession, type DocumentSurfaceDescriptor } from "./document-session";
import { on, state } from "./store";
import { mountedTheme, type MirroredTheme } from "../theme/loader";
import { t } from "../i18n/strings";
import { openLifetime } from "../ui/lifetime";
import { errorText } from "../host/errors";
export type { MirroredTheme } from "../theme/loader";

const normalized = (text: string): string => text.replace(/\r\n?/g, "\n");
const lineSeparator = (text: string): "\n" | "\r\n" =>
  text.includes("\r\n") && !/(^|[^\r])\n/.test(text) ? "\r\n" : "\n";

type Identity = { v: 1; doc: string; vault: string; session: string; surfaceId: string };
type ConflictReason = "epoch-changed" | "session-unavailable" | "history-unavailable"
  | "overlap" | "preimage" | "realigned" | "untracked" | "revision-gap";
const conflictReasons: Record<ConflictReason, true> = {
  "epoch-changed": true, "session-unavailable": true, "history-unavailable": true,
  overlap: true, preimage: true, realigned: true, untracked: true, "revision-gap": true,
};
export type RemoteMessage = Identity & (
  /** `now` is the name the note has today: `doc` stays the one the window was born with. */
  | { kind: "hello"; now?: string }
  /** Main to child: a main page just loaded found this window and asks it to say hello again. */
  | { kind: "announce" }
  /** Main to child: the main page is going away; until another one announces itself nobody listens. */
  | { kind: "leaving"; now?: string }
  /** Main to child: the note has just been renamed; the child greets the next main page with this name. */
  | { kind: "renamed"; now: string }
  /** `saved`: the main session has this text on disk. Absent counts as no: the child may hold the last copy. */
  | { kind: "snapshot"; text: string; epoch: string; revision: number; appliedSeq: number; diskRevision: string; saved?: boolean; now?: string }
  | { kind: "snapshot-error"; reason: string }
  | { kind: "operation"; epoch: string; seq: number; base: number; revision: number; operation: TextOperation }
  | { kind: "ack"; epoch: string; seq: number; base: number; revision: number; operation: TextOperation; now?: string }
  | { kind: "conflict"; epoch: string; seq: number; revision: number; reason: ConflictReason }
  | { kind: "resync"; text: string; epoch: string; revision: number; reason: "reload"; saved?: boolean }
  | { kind: "freeze"; epoch: string; token: string }
  | { kind: "thaw"; epoch: string; token: string }
  | { kind: "drain-ready"; epoch: string; token: string; seq: number; revision: number }
  /** Child to main: it cannot freeze, because it holds text the session lacks. */
  | { kind: "freeze-refused"; token: string; reason: string }
  /** Child to main: a link or tag the child cannot follow itself. */
  | { kind: "navigate"; target: NavigateTarget }
  /** Main to child: the theme as mounted, since the child has no IPC to mount its own. */
  | { kind: "theme"; theme: MirroredTheme }
  /** Main to child: the byte of the text just sent where the window was asked to open. Once, after the first snapshot. */
  | { kind: "reveal"; at: number }
  /** Child to main: would discarding the window's text keep it in History first? */
  | { kind: "keep-probe"; token: string }
  /** Main to child: the answer to `keep-probe`. */
  | { kind: "keep-mode"; token: string; keeps: boolean }
  /** Child to main: keep this text in History before the child discards it. */
  | { kind: "keep"; token: string; text: string }
  /** Main to child: the text of `keep` is in History. */
  | { kind: "kept"; token: string }
  /** Main to child: the text of `keep` is not in History; the child discards nothing. */
  | { kind: "keep-failed"; token: string; reason: string }
);

export type NavigateTarget =
  | { kind: "wikilink"; page: string; heading: string | null; block: string | null }
  | { kind: "path"; path: string }
  | { kind: "tag"; tag: string }
  | { kind: "figure"; doc: string };

/** How the main window follows what a child window clicked. */
export interface DocumentWindowNavigation {
  navigate(target: NavigateTarget, from: string): void;
}

let navigation: DocumentWindowNavigation | null = null;
/** Set by the shell that can open documents; `null` takes it back. */
export function setDocumentWindowNavigation(port: DocumentWindowNavigation | null): void {
  navigation = port;
}

/** How the main window keeps the text a child window is about to discard:
 * the same rule as «Usa la versione su disco» (`state/conflict-keep.ts`),
 * since the child has no IPC to run `version.keep` itself. */
export interface DocumentWindowKeeper {
  /** Whether discarding on `doc` keeps the text first (History mounted). */
  keeps(doc: string): boolean;
  /** Keeps `text` in the History of `doc`; a rejection means not kept. */
  keep(doc: string, text: string): Promise<void>;
}

let keeper: DocumentWindowKeeper | null = null;
/** Set by the shell that owns the History commands; `null` takes it back. */
export function setDocumentWindowKeeper(port: DocumentWindowKeeper | null): void {
  keeper = port;
}

/** How long the main window waits for the child to answer a freeze. */
export const FREEZE_WAIT_MS = 5000;

/// La finestra non ha risposto al congelamento entro `FREEZE_WAIT_MS`: né un
/// sì né un no. Il silenzio non dice che la sua coda è vuota; chi svuota le
/// finestre decide quanto aspettarla ancora (`document-windows.ts`).
export class DocumentWindowSilent extends Error {
  constructor(message = "La finestra non ha risposto: sessione mantenuta") {
    super(message);
    this.name = "DocumentWindowSilent";
  }
}

/// La finestra ha risposto al congelamento con un no (`freeze-refused`): ha
/// testo suo che la sessione non ha (un conflitto, la sorgente sostituita).
/// È un rifiuto vero: la finestra resta aperta, e il testo resta in lei.
/// `reason` è la causa tecnica detta dalla finestra, per la console; il
/// messaggio è la frase per chi sta guardando la finestra principale.
export class DocumentWindowRefused extends Error {
  constructor(readonly reason: string) {
    super(t("windows.error.refused"));
    this.name = "DocumentWindowRefused";
  }
}

/** The document has no text surface: a separate window cannot show it. */
export class DocumentWindowUnsupported extends Error {
  constructor(readonly doc: string) {
    super(`document ${doc} has no text surface for a separate window`);
    this.name = "DocumentWindowUnsupported";
  }
}

function validNavigateTarget(value: unknown): value is NavigateTarget {
  const target = record(value);
  if (!target) return false;
  switch (target.kind) {
    case "wikilink": return typeof target.page === "string"
      && (target.heading === null || typeof target.heading === "string")
      && (target.block === null || typeof target.block === "string");
    case "path": return typeof target.path === "string" && !!target.path;
    case "tag": return typeof target.tag === "string" && !!target.tag;
    case "figure": return typeof target.doc === "string" && !!target.doc;
    default: return false;
  }
}

function validMirroredTheme(value: unknown): value is MirroredTheme {
  const theme = record(value);
  if (!theme || typeof theme.light !== "string" || typeof theme.contrast !== "string"
    || !Array.isArray(theme.layers) || theme.layers.length > 8) return false;
  return theme.layers.every((entry) => {
    const layer = record(entry);
    return !!layer && typeof layer.layer === "string" && !!layer.layer && typeof layer.text === "string";
  });
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function counter(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
export function isRemoteMessage(value: unknown): value is RemoteMessage {
  const m = record(value);
  if (!m || m.v !== 1 || typeof m.doc !== "string" || !m.doc || typeof m.vault !== "string" || !m.vault
    || typeof m.session !== "string" || !m.session || typeof m.surfaceId !== "string" || !m.surfaceId) return false;
  if (m.now !== undefined && (typeof m.now !== "string" || !m.now)) return false;
  if (m.saved !== undefined && typeof m.saved !== "boolean") return false;
  switch (m.kind) {
    case "hello":
    case "announce":
    case "leaving": return true;
    case "renamed": return m.now !== undefined;
    case "snapshot": return typeof m.text === "string" && typeof m.epoch === "string" && !!m.epoch
      && counter(m.revision) && counter(m.appliedSeq) && typeof m.diskRevision === "string";
    case "snapshot-error": return typeof m.reason === "string";
    case "operation":
    case "ack": return typeof m.epoch === "string" && !!m.epoch && counter(m.seq) && counter(m.base)
      && counter(m.revision) && m.revision === m.base + 1 && validateOperation(m.operation as TextOperation) === null;
    case "conflict": return typeof m.epoch === "string" && !!m.epoch && counter(m.seq) && counter(m.revision)
      && typeof m.reason === "string" && Object.prototype.hasOwnProperty.call(conflictReasons, m.reason);
    case "resync": return typeof m.epoch === "string" && !!m.epoch && typeof m.text === "string"
      && counter(m.revision) && m.reason === "reload";
    case "freeze":
    case "thaw": return typeof m.epoch === "string" && !!m.epoch && typeof m.token === "string" && !!m.token;
    case "drain-ready": return typeof m.epoch === "string" && !!m.epoch && typeof m.token === "string"
      && !!m.token && counter(m.seq) && counter(m.revision);
    case "navigate": return validNavigateTarget(m.target);
    case "theme": return validMirroredTheme(m.theme);
    case "reveal": return counter(m.at);
    case "keep-probe":
    case "kept": return typeof m.token === "string" && !!m.token;
    case "keep-mode": return typeof m.token === "string" && !!m.token && typeof m.keeps === "boolean";
    case "keep": return typeof m.token === "string" && !!m.token && typeof m.text === "string";
    case "keep-failed":
    case "freeze-refused": return typeof m.token === "string" && !!m.token && typeof m.reason === "string";
    default: return false;
  }
}

interface Step { base: number; operation: TextOperation }
interface Authority {
  owner: DocumentSession;
  session: string;
  epoch: string;
  revision: number;
  steps: Step[];
  endpoints: Set<Endpoint>;
  applyingSurface: string | null;
  /// La sessione si è chiusa per sempre (cancellata, sparita dal disco,
  /// rilasciata): lo dice lei alle sue superfici con `closed()`.
  closed: boolean;
  detach: () => void;
}
interface Endpoint {
  request: DocumentWindowRequest;
  port: BroadcastChannel;
  active: boolean;
  ready: boolean;
  lastSeq: number;
  lastReply: RemoteMessage | null;
  frozenToken: string | null;
  drain: { token: string; resolve: () => void; reject: (reason: Error) => void; timer: number } | null;
  /// L'ultimo congelamento scaduto in silenzio e la risposta arrivata dopo.
  late: { token: string; answer: LateAnswer | null } | null;
  /// Il byte su cui la finestra nasce, finché non l'ha ricevuto.
  at: number | null;
}
/// Una autorità per **sessione**, non per percorso: una rinomina sposta la
/// stessa sessione sotto un altro nome e la sua autorità resta sua, e il nome
/// lasciato libero apre la finestra di una nota nuova con un'autorità nuova
/// (audit #513). Le sessioni di un vault si chiudono tutte quando il vault
/// cambia, quindi la sessione porta con sé anche il vault.
const authorities = new Map<DocumentSession, Authority>();
const identity = (request: DocumentWindowRequest): Identity => ({
  v: 1, doc: request.document, vault: request.vault, session: request.session, surfaceId: request.surfaceId,
});
const signedBy = (message: RemoteMessage, id: Identity): boolean =>
  message.doc === id.doc && message.vault === id.vault && message.session === id.session && message.surfaceId === id.surfaceId;
const unique = (): string => crypto.randomUUID();
/// Se il testo della sessione è quello del disco. Una finestra che riceve un
/// testo non salvato può restarne l'unica copia, e lo deve sapere.
function onDisk(owner: DocumentSession): boolean {
  const { dirty, base, result } = owner.snapshot();
  return !dirty && result === "ok" && base.kind === "descends_from";
}
/** The main window's theme for a child that cannot mount its own: without IPC
 * it reads neither the settings nor the installed themes. */
function sendTheme(endpoint: Endpoint): void {
  if (typeof document === "undefined" || !endpoint.active) return;
  endpoint.port.postMessage({ ...identity(endpoint.request), kind: "theme", theme: mountedTheme() } satisfies RemoteMessage);
}

export interface RemoteSurfaceHandle {
  channel: string;
  surfaceId: string;
  /// Il nome che la nota della finestra ha adesso.
  doc(): string;
  freeze(): Promise<void>;
  thaw(): void;
  /// La sessione della finestra si è chiusa per sempre (la nota cancellata o
  /// sparita dal disco): non c'è più niente da congelare né da salvare.
  ownerClosed(): boolean;
  /// La risposta arrivata dopo che l'ultimo `freeze` è scaduto in silenzio
  /// (`DocumentWindowSilent`): la coda svuotata o un rifiuto. `null` finché
  /// non arriva niente; un `freeze` o un `thaw` nuovo la azzera.
  lateAnswer(): LateAnswer | null;
  dispose(): Promise<void>;
}

/** What a child said after its freeze had already timed out. */
export type LateAnswer = { kind: "drained" } | { kind: "refused"; reason: string };

/** `profileFor` names the text profile the shell's registry shows the read
 * document with, or `null` when its surface is not text: then no window.
 * `at` is the byte the window opens on, when it was asked for a point. */
export function attachRemoteSurface(doc: string, vault: string, profileFor: ProfileFor, at: number | null = null): Promise<RemoteSurface> {
  return attach(doc, vault, profileFor, null, at);
}

type ProfileFor = (source: DocumentSurfaceDescriptor) => string | null;
export interface RemoteSurface { request: DocumentWindowRequest; handle: RemoteSurfaceHandle }

/// Una finestra rimasta dalla pagina principale di prima, sul canale con cui è
/// nata. Le si chiede di salutare di nuovo; quando risponde la si riprende con
/// `attach`, e il suo testo si confronta con quello della sessione.
export interface RemoteArrival {
  /// La finestra ha risposto. Una che non risponde lascia la promessa in
  /// sospeso: se si sveglia tardi, saluta lo stesso e si riprende allora.
  answered: Promise<void>;
  /// `nameNow` traduce il nome che la finestra conosce in quello di adesso: una
  /// rinomina venuta dopo l'ultima che ha sentito non può saperla.
  attach(profileFor: (doc: string, source: DocumentSurfaceDescriptor) => string | null, nameNow?: (doc: string) => string): Promise<RemoteSurface>;
  /// Smette di ascoltarla. Dopo un `attach` riuscito non fa niente.
  stop(): void;
}

interface Left { request: DocumentWindowRequest; port: BroadcastChannel; hello: () => RemoteMessage }

export function awaitRemoteSurface(request: DocumentWindowRequest): RemoteArrival {
  const port = new BroadcastChannel(request.channel);
  const id = identity(request);
  let hello: RemoteMessage & { kind: "hello" } = { ...id, kind: "hello" };
  let taken = false;
  const answered = new Promise<void>((resolve) => {
    port.onmessage = (event: MessageEvent<unknown>) => {
      if (!isRemoteMessage(event.data) || event.data.kind !== "hello" || !signedBy(event.data, id)) return;
      hello = event.data;
      resolve();
    };
  });
  port.postMessage({ ...id, kind: "announce" } satisfies RemoteMessage);
  return {
    answered,
    attach: async (profileFor, nameNow = (doc) => doc) => {
      const doc = nameNow(hello.now ?? request.document);
      const surface = await attach(doc, request.vault, (source) => profileFor(doc, source), { request, port, hello: () => hello });
      taken = true;
      return surface;
    },
    stop: () => {
      if (taken) return;
      port.onmessage = null;
      port.close();
    },
  };
}

async function attach(doc: string, vault: string, profileFor: ProfileFor, left: Left | null, at: number | null = null): Promise<RemoteSurface> {
  if (!doc || !vault || state.vaultRoot !== vault) throw new Error(t("errors.bridge.vault_gone"));
  const known = documentSessions.get(doc);
  let releaseLease = documentSessions.retain(doc);
  let authority: Authority;
  try {
    const source = await documentSessions.readForSurface(doc);
    const profile = profileFor(source);
    if (profile === null) throw new DocumentWindowUnsupported(doc);
    const owner = documentSessions.get(doc);
    if (state.vaultRoot !== vault || !owner || owner.snapshot().lifecycle !== "open") throw new Error(t("errors.bridge.session_changed"));
    // Nata la sessione, il prestito passa dal nome a lei: dopo una rinomina
    // tiene la sessione sotto il nome nuovo, e il nome di prima resta libero
    // per una nota nuova (#513).
    const ownerLease = documentSessions.retainSession(owner);
    releaseLease();
    releaseLease = ownerLease;
    const old = authorities.get(owner);
    if (old) {
      authority = old;
    } else {
      const created: Authority = { owner, session: unique(), epoch: unique(), revision: 0, steps: [], endpoints: new Set(),
        applyingSurface: null, closed: false, detach: () => {} };
      const detachSurface = documentSessions.attachSurface(doc, {
        id: `bridge:${created.session}`,
        closed: () => { created.closed = true; },
        // Subito, senza aspettare una battuta: se la pagina principale muore
        // adesso, il nome di prima può essere già di un'altra nota.
        renamed: (now) => {
          for (const endpoint of created.endpoints) if (endpoint.active) {
            endpoint.port.postMessage({ ...identity(endpoint.request), kind: "renamed", now } satisfies RemoteMessage);
          }
        },
        sync: (update) => {
          if (authorities.get(owner) !== created || state.vaultRoot !== vault || documentSessions.get(owner.id) !== owner) return;
          if (update.kind === "operation") {
            const base = created.revision++;
            created.steps.push({ base, operation: update.operation });
            if (created.steps.length > 256) created.steps.shift();
            for (const endpoint of created.endpoints) {
              if (endpoint.active && endpoint.ready && endpoint.request.surfaceId !== created.applyingSurface) {
                endpoint.port.postMessage({ ...identity(endpoint.request), kind: "operation", epoch: created.epoch,
                  seq: 0, base, revision: created.revision, operation: update.operation } satisfies RemoteMessage);
              }
            }
          } else {
            created.epoch = unique();
            created.revision = 0;
            created.steps.length = 0;
            for (const endpoint of created.endpoints) if (endpoint.active && endpoint.ready) {
              endpoint.port.postMessage({ ...identity(endpoint.request), kind: "resync", epoch: created.epoch,
                text: update.text, revision: created.revision, reason: "reload", saved: onDisk(owner) } satisfies RemoteMessage);
            }
          }
        },
      });
      // The theme follows the main window: every change goes to whoever is
      // connected, and the subscription dies with the authority.
      const stopTheme = on("theme", () => {
        for (const endpoint of created.endpoints) if (endpoint.active && endpoint.ready) sendTheme(endpoint);
      });
      created.detach = () => {
        stopTheme();
        detachSurface();
      };
      authorities.set(owner, created);
      authority = created;
    }
    const request: DocumentWindowRequest = left?.request ?? {
      surface: "document", channel: `docwin-${unique()}`, document: doc, vault,
      session: authority.session, surfaceId: `remote:${unique()}`, profile,
    };
    const port = left?.port ?? new BroadcastChannel(request.channel);
    const endpoint: Endpoint = { request, port, active: true, ready: false, lastSeq: 0, lastReply: null, frozenToken: null, drain: null, late: null, at };
    authority.endpoints.add(endpoint);
    // La finestra resta della sessione anche dopo una rinomina: la si cerca col
    // suo id di adesso (`owner.id`), mentre la richiesta resta l'identità del canale
    // con cui la finestra è nata e con cui firma i messaggi.
    const scoped = (): boolean => endpoint.active && state.vaultRoot === vault && documentSessions.get(owner.id) === owner
      && authorities.get(owner) === authority;
    const reply = (message: RemoteMessage): void => { if (endpoint.active) port.postMessage(message); };
    port.onmessage = (event: MessageEvent<unknown>) => {
      if (!endpoint.active || !isRemoteMessage(event.data)) return;
      const message = event.data;
      if (!signedBy(message, identity(request))) return;
      if (!scoped()) {
        if (message.kind === "hello") {
          reply({ ...identity(request), kind: "snapshot-error", reason: "Sessione documento o vault non più disponibile" });
        } else if (message.kind === "operation") {
          reply({ ...identity(request), kind: "conflict", epoch: authority.epoch, seq: message.seq,
            revision: authority.revision, reason: "session-unavailable" });
        } else if (message.kind === "keep-probe") {
          reply({ ...identity(request), kind: "keep-mode", token: message.token, keeps: false });
        } else if (message.kind === "keep") {
          reply({ ...identity(request), kind: "keep-failed", token: message.token, reason: t("errors.bridge.session_changed") });
        }
        return;
      }
      if (message.kind === "hello") {
        endpoint.ready = true;
        const snapshot = owner.snapshot();
        reply({ ...identity(request), kind: "snapshot", text: snapshot.text, epoch: authority.epoch,
          revision: authority.revision, appliedSeq: endpoint.lastSeq, saved: onDisk(owner), now: owner.id,
          diskRevision: snapshot.base.kind === "descends_from" ? snapshot.base.value : "" });
        sendTheme(endpoint);
        if (endpoint.at !== null) {
          reply({ ...identity(request), kind: "reveal", at: endpoint.at });
          endpoint.at = null;
        }
        if (endpoint.drain) reply({ ...identity(request), kind: "freeze", epoch: authority.epoch, token: endpoint.drain.token });
        return;
      }
      if (!endpoint.ready) return;
      if (message.kind === "navigate") {
        navigation?.navigate(message.target, owner.id);
        return;
      }
      // Before discarding its text the child asks whether it will be kept,
      // then hands it over: it discards only after `kept`.
      if (message.kind === "keep-probe") {
        reply({ ...identity(request), kind: "keep-mode", token: message.token, keeps: keeper?.keeps(owner.id) ?? false });
        return;
      }
      if (message.kind === "keep") {
        const port = keeper;
        if (!port || !port.keeps(owner.id)) {
          reply({ ...identity(request), kind: "keep-failed", token: message.token, reason: t("errors.bridge.keep_unavailable") });
          return;
        }
        port.keep(owner.id, message.text).then(
          () => reply({ ...identity(request), kind: "kept", token: message.token }),
          (error: unknown) => reply({ ...identity(request), kind: "keep-failed", token: message.token, reason: errorText(error) }),
        );
        return;
      }
      if (message.kind === "operation") {
        if (message.epoch !== authority.epoch) {
          reply({ ...identity(request), kind: "conflict", epoch: authority.epoch, seq: message.seq,
            revision: authority.revision, reason: "epoch-changed" });
          return;
        }
        if (message.seq === 0) return;
        if (message.seq === endpoint.lastSeq && endpoint.lastReply) { reply(endpoint.lastReply); return; }
        if (message.seq !== endpoint.lastSeq + 1) return;
        const now = authority.revision;
        let operation = message.operation;
        if (message.base > now || message.base < (authority.steps[0]?.base ?? now)) {
          reply({ ...identity(request), kind: "conflict", epoch: authority.epoch, seq: message.seq, revision: now, reason: "history-unavailable" });
          return;
        }
        for (const step of authority.steps) if (step.base >= message.base) {
          const pair = transformPair(operation, step.operation);
          if (!pair) {
            reply({ ...identity(request), kind: "conflict", epoch: authority.epoch, seq: message.seq, revision: authority.revision, reason: "overlap" });
            return;
          }
          operation = pair[0];
        }
        const before = owner.text();
        const applied = tryApplyOperation(normalized(before), operation);
        if (applied.kind !== "applied") {
          reply({ ...identity(request), kind: "conflict", epoch: authority.epoch, seq: message.seq, revision: authority.revision, reason: "preimage" });
          return;
        }
        const base = authority.revision;
        authority.applyingSurface = request.surfaceId;
        let result;
        try {
          const separator = lineSeparator(before);
          const updated = separator === "\r\n" ? applied.text.replace(/\n/g, separator) : applied.text;
          result = documentSessions.acceptSurfaceChange(owner.id, request.surfaceId, { text: updated, operation });
        } finally {
          authority.applyingSurface = null;
        }
        if (result.kind !== "accepted" || authority.revision !== base + 1) {
          reply({ ...identity(request), kind: "conflict", epoch: authority.epoch, seq: message.seq,
            revision: authority.revision, reason: result.kind === "accepted" ? "revision-gap" : result.kind });
          return;
        }
        endpoint.lastSeq = message.seq;
        endpoint.lastReply = { ...identity(request), kind: "ack", epoch: authority.epoch,
          seq: message.seq, base, revision: authority.revision, operation, now: owner.id };
        reply(endpoint.lastReply);
        return;
      }
      if (message.kind === "drain-ready" && message.epoch === authority.epoch && message.seq === endpoint.lastSeq
        && message.revision === authority.revision) {
        if (endpoint.drain && message.token === endpoint.drain.token) {
          const pending = endpoint.drain;
          endpoint.drain = null;
          clearTimeout(pending.timer);
          pending.resolve();
        } else if (endpoint.late && !endpoint.late.answer && message.token === endpoint.late.token) {
          endpoint.late.answer = { kind: "drained" };
        }
        return;
      }
      if (message.kind === "freeze-refused") {
        console.warn("document window refused to freeze:", message.reason);
        if (endpoint.drain && message.token === endpoint.drain.token) {
          const pending = endpoint.drain;
          endpoint.drain = null;
          endpoint.frozenToken = null;
          clearTimeout(pending.timer);
          pending.reject(new DocumentWindowRefused(message.reason));
        } else if (endpoint.late && !endpoint.late.answer && message.token === endpoint.late.token) {
          endpoint.frozenToken = null;
          endpoint.late.answer = { kind: "refused", reason: message.reason };
        }
      }
    };
    // Una ricarica butta questa pagina senza chiudere la finestra: glielo si
    // dice, così si ferma subito invece di mostrarsi collegata a nessuno.
    const leave = (): void => reply({ ...identity(request), kind: "leaving", now: owner.id });
    const life = openLifetime();
    if (typeof window !== "undefined") life.listen(window, "pagehide", leave);
    // La finestra ritrovata ha già salutato chi la aspettava: la risposta è di
    // chi l'ha ripresa.
    if (left) port.onmessage(new MessageEvent("message", { data: left.hello() }));
    let disposed = false;
    let disposing: Promise<void> | null = null;
    return { request, handle: {
      channel: request.channel, surfaceId: request.surfaceId, doc: () => owner.id,
      freeze: () => {
        if (!scoped()) return Promise.reject(new Error("Finestra non connessa alla sessione"));
        if (endpoint.drain) return Promise.reject(new Error("Drain già in corso"));
        const token = unique();
        endpoint.late = null;
        return new Promise<void>((resolve, reject) => {
          const timer = globalThis.setTimeout(() => {
            endpoint.drain = null;
            // Una risposta che arriva adesso vale ancora: chi svuota le
            // finestre la legge con `lateAnswer()` prima di arrendersi.
            endpoint.late = { token, answer: null };
            reject(new DocumentWindowSilent());
          }, FREEZE_WAIT_MS);
          endpoint.drain = { token, resolve, reject, timer };
          endpoint.frozenToken = token;
          // Una finestra che non ha ancora salutato riceve il congelamento
          // subito dopo la sua fotografia; se non saluta mai, è silenzio.
          if (endpoint.ready) reply({ ...identity(request), kind: "freeze", epoch: authority.epoch, token });
        });
      },
      thaw: () => {
        endpoint.late = null;
        if (endpoint.active && endpoint.frozenToken) {
          reply({ ...identity(request), kind: "thaw", epoch: authority.epoch, token: endpoint.frozenToken });
          endpoint.frozenToken = null;
        }
      },
      ownerClosed: () => authority.closed,
      lateAnswer: () => endpoint.late?.answer ?? null,
      dispose: () => {
        if (disposed) return Promise.resolve();
        if (disposing) return disposing;
        if (endpoint.drain) return Promise.reject(new Error("Drain in corso: impossibile rilasciare la sessione"));
        disposing = (async () => {
          releaseLease();
          // Si rilascia soltanto la propria sessione, sotto il suo nome di
          // adesso: una sessione nuova nata sotto lo stesso nome (la nota
          // cancellata e ricreata) non è di questa finestra.
          if (documentSessions.get(owner.id) === owner) {
            try {
              await releaseSession(owner.id);
            } catch (error) {
              releaseLease = documentSessions.retainSession(owner);
              throw error;
            }
          }
          disposed = true;
          endpoint.active = false;
          port.onmessage = null;
          port.close();
          life.close();
          authority.endpoints.delete(endpoint);
          if (authority.endpoints.size === 0) {
            authority.detach();
            if (authorities.get(owner) === authority) authorities.delete(owner);
          }
        })();
        return disposing.finally(() => { disposing = null; });
      },
    } };
  } catch (error) {
    releaseLease();
    // La sessione nata solo per questa finestra non resta aperta senza nessuno;
    // `release` lascia stare quella che intanto serve ad altri.
    if (!known && state.vaultRoot === vault && documentSessions.get(doc)) {
      await releaseSession(doc).catch((failure: unknown) => { console.error(failure); });
    }
    throw error;
  }
}

/** How long the child waits for any answer of the main window before saying that it is gone. */
const PROBE_WAIT_MS = 5000;
/** How long the child waits for the text to be kept (a write to disk). */
const KEEP_WAIT_MS = 15000;

export interface ChildBridge {
  sendEdit(text: string, operation: TextOperation): void;
  resolveConflict(choice: "mine" | "theirs"): void;
  /** Whether discarding the window's text keeps it in History first: the
   * main window answers, since it owns the History commands. */
  discardKeeps(): Promise<boolean>;
  /** Keeps the window's text in History, then discards it. A keep that fails
   * (or gets no answer) discards nothing and rejects with the reason. */
  discardKeeping(): Promise<void>;
  /** Hands a link or tag to the main window, which can open it. */
  navigate(target: NavigateTarget): void;
  /** Asks the main window whether it is still there: without an answer the
   * state becomes `lost`. One message on a channel between pages, no IPC. */
  check(): void;
  /** Whether the window has text the main window never confirmed, or nobody to confirm it. */
  undelivered(): boolean;
  dispose(): boolean;
}

/// Perché la finestra principale non ha preso una modifica, con parole che
/// dicono anche che cosa fare. Più cause tecniche hanno la stessa frase.
function conflictSentence(reason: ConflictReason): string {
  switch (reason) {
    case "epoch-changed":
    case "overlap":
      return t("errors.bridge.diverged");
    // La sessione rifiuta ogni modifica finché la nota è prestata a un'altra
    // app o aspetta la risposta su una cancellazione.
    case "realigned":
      return t("errors.bridge.locked", { resume: t("lend.resume"), keep: t("windows.keep_local") });
    case "untracked":
    case "session-unavailable":
      return t("errors.bridge.note_gone");
    case "history-unavailable":
    case "preimage":
    case "revision-gap":
      return t("errors.bridge.out_of_step");
  }
}

export function attachChildBridge(
  request: DocumentWindowRequest,
  apply: (text: string, operation: TextOperation | null) => void,
  current: () => string,
  onState: (state: { kind: "ready" | "frozen" | "error" | "lost"; reason?: string }) => void,
  onTheme?: (theme: MirroredTheme) => void,
  onReveal?: (at: number) => void,
): ChildBridge {
  const port = new BroadcastChannel(request.channel);
  const id = identity(request);
  let alive = true;
  let initialized = false;
  let frozen = false;
  let failed = false;
  let authoritative = "";
  let separator: "\n" | "\r\n" = "\n";
  let epoch = "";
  let revision = 0;
  let nextSeq = 0;
  let outstanding = false;
  const pending: { seq: number; operation: TextOperation }[] = [];
  let freezeToken: string | null = null;
  let frozenToken: string | null = null;
  let recovery: string | null = null;
  /// Il nome della nota adesso: dopo una rinomina non è quello del canale.
  let now = request.document;
  /// La finestra ha mostrato un testo: da lì in poi può averne da perdere.
  let shown = false;
  /// La finestra principale non risponde: il testo resta qui, in sola lettura.
  let lost = false;
  /// Una pagina principale nuova ha chiamato: si aspetta la sua fotografia, e
  /// intanto ciò che si scrive resta in `pending`.
  let resuming = false;
  /// Il testo di qui potrebbe non essere mai arrivato sul disco: è cambiato,
  /// qui o nella finestra principale, dopo l'ultima fotografia, oppure la
  /// fotografia stessa non era salvata. Un salvataggio venuto dopo non lo si
  /// sa: si può chiedere una volta di troppo, mai perdere.
  let touched = false;
  /// Quante volte la finestra principale ha parlato: una domanda sorpassata da
  /// un altro suo messaggio non dice che di là non c'è nessuno.
  let voices = 0;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  /// The questions to the main window still waiting for an answer.
  const asks = new Map<string, { settle: (message: RemoteMessage) => void; fail: (error: Error) => void }>();
  const ask = (message: RemoteMessage & { token: string }, waitMs: number): Promise<RemoteMessage> =>
    new Promise<RemoteMessage>((resolve, reject) => {
      const done = (): void => {
        clearTimeout(timer);
        asks.delete(message.token);
      };
      const timer = globalThis.setTimeout(() => {
        done();
        reject(new Error(t("errors.bridge.no_answer")));
      }, waitMs);
      asks.set(message.token, {
        settle: (answer) => { done(); resolve(answer); },
        fail: (error) => { done(); reject(error); },
      });
      port.postMessage(message);
    });
  const awaiting = (): boolean => resuming || (!failed && (outstanding || !initialized));
  const lose = (): void => {
    if (!alive || !shown || lost) return;
    lost = true;
    onState({ kind: "lost" });
  };
  /// Un timer solo, rimesso da capo a ogni domanda e a ogni risposta.
  const watch = (): void => {
    if (watchdog !== null) clearTimeout(watchdog);
    watchdog = globalThis.setTimeout(() => {
      watchdog = null;
      if (awaiting()) lose();
    }, PROBE_WAIT_MS);
  };
  const greet = (): void => {
    port.postMessage({ ...id, kind: "hello", now } satisfies RemoteMessage);
    watch();
  };
  const sendFirst = (): void => {
    port.postMessage({ ...id, kind: "operation", epoch, seq: pending[0].seq, base: revision,
      revision: revision + 1, operation: pending[0].operation } satisfies RemoteMessage);
    watch();
  };
  const sendNext = (): void => {
    if (!initialized || resuming || outstanding || failed || !pending.length || !alive) return;
    outstanding = true;
    sendFirst();
  };
  /// Il testo dopo l'ultima modifica mandata; `null` se va ricalcolato da ciò
  /// che la principale ha confermato e da ciò che aspetta.
  let written: string | null = null;
  /// La causa tecnica del fermo, per la console e per il rifiuto al
  /// congelamento, e la frase che la finestra mostra a chi scrive.
  let failedReason = "";
  let failedSentence = "";
  /// La finestra può avere testo suo soltanto dopo una fotografia (`sendEdit`
  /// la richiede) o mentre tiene `recovery`, il testo scelto con «tengo il
  /// mio» in attesa della fotografia nuova. Prima della prima fotografia non
  /// ha mostrato né scritto niente.
  const holdsText = (): boolean => initialized || recovery !== null;
  /// Una finestra fallita che ha testo suo (un conflitto, la sorgente
  /// sostituita, la fotografia nuova rifiutata mentre tiene `recovery`) al
  /// congelamento risponde di no, con la ragione, invece di tacere: il
  /// silenzio, per la principale, vuol dire soltanto «non risponde».
  const refuseFreeze = (token: string): void => {
    port.postMessage({ ...id, kind: "freeze-refused", token, reason: failedReason } satisfies RemoteMessage);
  };
  const report = (reason: string, sentence: string): void => {
    failed = true;
    failedReason = reason;
    failedSentence = sentence;
    console.warn("document window on hold:", reason);
    onState({ kind: "error", reason: sentence });
    if (freezeToken && holdsText()) {
      refuseFreeze(freezeToken);
      freezeToken = null;
      // La chiusura è saltata e nessuno la scioglierà: la finestra resta aperta
      // e chi scrive deve poter scegliere che cosa fare del suo testo.
      frozen = false;
      frozenToken = null;
    }
  };
  const finishFreeze = (): void => {
    if (!freezeToken || outstanding || pending.length || failed) return;
    port.postMessage({ ...id, kind: "drain-ready", epoch, token: freezeToken, seq: nextSeq, revision } satisfies RemoteMessage);
    freezeToken = null;
  };
  /// La finestra è ferma e il suo testo è cambiato sotto: la conferma già data
  /// parlava di una revisione di prima, e la principale l'ha scartata. La si
  /// ripete con quella di adesso; se era arrivata, la seconda non fa niente.
  const confirmFreezeAgain = (): void => {
    if (frozen) freezeToken ??= frozenToken;
    finishFreeze();
  };
  /// La finestra principale ha parlato: se la si credeva persa, si torna dov'era.
  const heard = (): void => {
    if (awaiting()) watch();
    if (!lost) return;
    lost = false;
    if (failed) onState({ kind: "error", reason: failedSentence });
    else if (frozen) onState({ kind: "frozen" });
    else if (initialized && !resuming) {
      onState({ kind: "ready" });
      // Ripetere l'ultima richiesta non la applica due volte: ha il suo numero.
      if (outstanding) sendFirst();
    }
  };
  /// La fotografia di una pagina principale nuova, che di questa finestra sa
  /// solo ciò che è arrivato sul disco o in una bozza. Passa ciò che il testo
  /// qui ha in più quando lo si può dimostrare; se i due testi divergono si
  /// chiede, perché l'unica copia delle ultime battute può essere questa.
  const reconcile = (snapshot: RemoteMessage & { kind: "snapshot" }): void => {
    resuming = false;
    // «Tengo il mio» era la risposta a un altro testo: si chiede di nuovo.
    const asked = failed || recovery !== null;
    recovery = null;
    initialized = true;
    const text = normalized(snapshot.text);
    const mine = normalized(current());
    let reached: string | null = authoritative;
    let landed = reached === text ? 0 : -1;
    pending.forEach((intent, index) => {
      const next = reached === null ? null : tryApplyOperation(reached, intent.operation);
      reached = next?.kind === "applied" ? next.text : null;
      if (reached === text) landed = index + 1;
    });
    authoritative = text;
    separator = lineSeparator(snapshot.text);
    epoch = snapshot.epoch;
    revision = snapshot.revision;
    nextSeq = snapshot.appliedSeq;
    if (mine === text) {
      pending.length = 0;
      failed = false;
      touched = snapshot.saved !== true;
    } else if (!asked && landed >= 0 && reached === mine) {
      pending.splice(0, landed);
      for (const intent of pending) intent.seq = ++nextSeq;
    } else if (!asked && !touched) {
      apply(snapshot.text, null); // Il testo di qui era sul disco, e nessuno l'ha cambiato: vale il file.
      touched = snapshot.saved !== true;
    } else {
      report("Finestra principale ricaricata con un testo diverso", t("errors.bridge.main_restarted"));
      return;
    }
    onState({ kind: "ready" });
    sendNext();
  };
  port.onmessage = (event: MessageEvent<unknown>) => {
    if (!alive || !isRemoteMessage(event.data)) return;
    const message = event.data;
    if (!signedBy(message, id)) return;
    if ((message.kind === "snapshot" || message.kind === "ack" || message.kind === "leaving"
      || message.kind === "renamed") && message.now) now = message.now;
    voices++;
    // Un ack conferma ciò che si era mandato; ogni altro messaggio può spostare
    // il punto da cui si contano le modifiche.
    if (message.kind !== "ack") written = null;
    if (message.kind === "leaving") { lose(); return; }
    if (message.kind === "announce") {
      // Ciò che si era chiesto alla pagina di prima non avrà risposta.
      outstanding = false;
      frozen = false;
      frozenToken = null;
      freezeToken = null;
      resuming = holdsText();
      if (!resuming) failed = false;
      for (const waiting of [...asks.values()]) waiting.fail(new Error(t("errors.bridge.no_answer")));
      greet();
      return;
    }
    heard();
    if (message.kind === "renamed") return;
    if (message.kind === "theme") { onTheme?.(message.theme); return; }
    if (message.kind === "reveal") { if (initialized && !resuming) onReveal?.(message.at); return; }
    if (message.kind === "keep-mode" || message.kind === "kept" || message.kind === "keep-failed") {
      asks.get(message.token)?.settle(message);
      return;
    }
    if (message.kind === "snapshot-error") { report(message.reason, t("errors.bridge.note_gone")); return; }
    if (message.kind === "snapshot") {
      if (resuming) { reconcile(message); return; }
      if (initialized || pending.length) return;
      initialized = true;
      shown = true;
      touched = recovery !== null || message.saved !== true;
      separator = lineSeparator(message.text);
      authoritative = normalized(message.text);
      epoch = message.epoch;
      revision = message.revision;
      nextSeq = message.appliedSeq;
      if (recovery !== null) {
        const kept = recovery;
        recovery = null;
        if (normalized(kept) !== authoritative) {
          pending.push({ seq: ++nextSeq, operation: operationFromText(authoritative, normalized(kept)) });
        }
      } else {
        apply(message.text, null); // Bootstrap or explicit discard, never an untracked edit.
      }
      onState({ kind: "ready" });
      sendNext();
      return;
    }
    if (resuming) return; // Parla ancora la pagina di prima.
    if (message.kind === "thaw") {
      if (frozen && frozenToken === message.token) {
        frozen = false;
        frozenToken = null;
        freezeToken = null;
        if (!failed) onState({ kind: "ready" });
      }
      return;
    }
    if (message.kind === "freeze" && failed && holdsText()) { refuseFreeze(message.token); return; }
    if (!initialized || failed) return;
    if (message.kind === "hello" || message.kind === "drain-ready" || message.kind === "freeze-refused" || message.kind === "navigate"
      || message.kind === "keep-probe" || message.kind === "keep") return;
    if (message.kind !== "resync" && message.epoch !== epoch) return;
    if (message.kind === "freeze") {
      frozenToken = message.token;
      frozen = true;
      freezeToken = message.token;
      onState({ kind: "frozen" }); // Host disables input before the acknowledgement.
      finishFreeze();
      return;
    }
    if (message.kind === "conflict") {
      if (pending[0]?.seq === message.seq) report(`Conflitto ${message.reason}`, conflictSentence(message.reason));
      return;
    }
    if (message.kind === "resync") {
      if (message.epoch === epoch && message.revision <= revision) return;
      if (pending.length) { report("Sorgente sostituita con modifiche locali in attesa", t("errors.bridge.diverged")); return; }
      epoch = message.epoch;
      revision = message.revision;
      separator = lineSeparator(message.text);
      authoritative = normalized(message.text);
      touched = message.saved !== true;
      apply(message.text, null);
      confirmFreezeAgain();
      return;
    }
    if (message.kind === "operation") {
      if (message.revision <= revision) return;
      if (message.base !== revision) { report("Sequenza remota interrotta", t("errors.bridge.out_of_step")); return; }
      const changed = tryApplyOperation(authoritative, message.operation);
      if (changed.kind !== "applied") { report("Operazione remota malformata", t("errors.bridge.out_of_step")); return; }
      let remote = message.operation;
      const rebased: TextOperation[] = [];
      for (const intent of pending) {
        const pair = transformPair(intent.operation, remote);
        if (!pair) { report("Modifiche concorrenti sovrapposte", t("errors.bridge.diverged")); return; }
        rebased.push(pair[0]);
        remote = pair[1];
      }
      const next = tryApplyOperation(normalized(current()), remote);
      if (next.kind !== "applied") { report("Impossibile riallineare le modifiche locali", t("errors.bridge.out_of_step")); return; }
      authoritative = changed.text;
      touched = true;
      revision = message.revision;
      pending.forEach((intent, index) => { intent.operation = rebased[index]; });
      apply(separator === "\r\n" ? next.text.replace(/\n/g, separator) : next.text, remote);
      sendNext();
      confirmFreezeAgain();
      return;
    }
    if (message.kind === "ack") {
      if (!outstanding || pending[0]?.seq !== message.seq) return;
      if (message.revision <= revision) { report("Acknowledgement obsoleto", t("errors.bridge.out_of_step")); return; }
      if (message.base !== revision) { report("Acknowledgement fuori sequenza", t("errors.bridge.out_of_step")); return; }
      const changed = tryApplyOperation(authoritative, message.operation);
      if (changed.kind !== "applied") { report("Acknowledgement non valido", t("errors.bridge.out_of_step")); return; }
      const intent = pending[0];
      const expected = tryApplyOperation(authoritative, intent.operation);
      if (expected.kind !== "applied" || expected.text !== changed.text) {
        report("Riallineamento non verificato", t("errors.bridge.out_of_step")); return;
      }
      pending.shift();
      outstanding = false;
      authoritative = changed.text;
      revision = message.revision;
      sendNext();
      finishFreeze();
    }
  };
  function resolveConflict(choice: "mine" | "theirs"): void {
    if (!alive || !failed || frozen) throw new Error(t("errors.bridge.drain_conflict"));
    recovery = choice === "mine" ? current() : null;
    pending.length = 0;
    written = null;
    outstanding = false;
    failed = false;
    initialized = false;
    greet();
  }
  greet();
  let checking = false;
  return {
    sendEdit: (text, operation) => {
      if (!alive || frozen || failed || lost || !initialized) throw new Error(t("errors.bridge.not_ready"));
      const previous = written ?? pending.reduce<string | null>((value, intent) => {
        if (value === null) return null;
        const next = tryApplyOperation(value, intent.operation);
        return next.kind === "applied" ? next.text : null;
      }, authoritative);
      const changed = previous === null ? null : tryApplyOperation(previous, operation);
      if (!changed || changed.kind !== "applied" || changed.text !== normalized(text)) {
        const sentence = t("errors.bridge.out_of_step");
        report("Modifica locale non valida", sentence);
        throw new Error(sentence);
      }
      pending.push({ seq: ++nextSeq, operation });
      written = changed.text;
      touched = true;
      sendNext();
    },
    navigate: (target) => {
      if (alive) port.postMessage({ ...id, kind: "navigate", target } satisfies RemoteMessage);
    },
    resolveConflict,
    check: () => {
      if (!alive || !shown || checking) return;
      checking = true;
      const before = voices;
      ask({ ...id, kind: "keep-probe", token: crypto.randomUUID() }, PROBE_WAIT_MS)
        .catch(() => { if (voices === before) lose(); })
        .finally(() => { checking = false; });
    },
    undelivered: () => alive && (lost || pending.length > 0 || outstanding || recovery !== null
      || (failed && initialized && normalized(current()) !== authoritative)),
    discardKeeps: async () => {
      if (!alive) throw new Error(t("errors.bridge.not_ready"));
      const answer = await ask({ ...id, kind: "keep-probe", token: crypto.randomUUID() }, PROBE_WAIT_MS);
      return answer.kind === "keep-mode" && answer.keeps;
    },
    discardKeeping: async () => {
      if (!alive || !failed || frozen) throw new Error(t("errors.bridge.drain_conflict"));
      const text = current();
      const answer = await ask({ ...id, kind: "keep", token: crypto.randomUUID(), text }, KEEP_WAIT_MS);
      if (answer.kind === "keep-failed") throw new Error(answer.reason);
      if (answer.kind !== "kept") throw new Error(t("errors.bridge.no_answer"));
      // Only the text that was kept is discarded.
      if (current() !== text) throw new Error(t("errors.bridge.text_changed"));
      resolveConflict("theirs");
    },
    dispose: () => {
      if (!alive) return true;
      if (pending.length || outstanding) return false;
      alive = false;
      if (watchdog !== null) clearTimeout(watchdog);
      for (const waiting of [...asks.values()]) waiting.fail(new Error(t("errors.bridge.not_ready")));
      port.onmessage = null;
      port.close();
      return true;
    },
  };
}
