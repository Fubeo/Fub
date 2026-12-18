// Chi firma le risposte, i commenti e le revisioni del documento (Piano 7 T29):
// il nome di Impostazioni › Profilo (`profile.name`, di questa macchina) e la
// firma scelta per il vault (`comments.author`: il nome, le iniziali o
// niente), le stesse chiavi dei commenti delle note
// (`markdown/comments/author.ts`, che non si importa: porta con sé
// CodeMirror). Il motore vuole sempre un nome: senza firma si firma
// «Anonimo», come Word scrive «Autore».
//
// L'autorità è il file delle impostazioni: si legge quando si apre il
// documento e prima di una risposta, mai a ogni battuta.
import { api } from "../../../host/ipc";
import { settings } from "../../../host/query";

export const PROFILE_NAME_KEY = "profile.name";
export const COMMENTS_AUTHOR_KEY = "comments.author";

export type SignMode = "nome" | "iniziali" | "niente";

export interface DocSigner {
  readonly name: string;
  readonly mode: SignMode;
}

let known: DocSigner = { name: "", mode: "nome" };

/** Un nome su una riga, con gli spazi in fila ridotti a uno. */
export function cleanSignerName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

const modeOf = (value: unknown): SignMode => (value === "iniziali" || value === "niente" ? value : "nome");

/** L'ultimo valore letto. */
export function lastDocSigner(): DocSigner {
  return known;
}

/** Legge nome e firma; una lettura che non riesce lascia l'ultimo valore. */
export async function readDocSigner(): Promise<DocSigner> {
  try {
    const entries = await settings();
    const value = (key: string) => entries.find((entry) => entry.spec.key === key)?.value;
    const name = value(PROFILE_NAME_KEY);
    known = { name: typeof name === "string" ? cleanSignerName(name) : "", mode: modeOf(value(COMMENTS_AUTHOR_KEY)) };
  } catch {
    // Senza impostazioni leggibili vale l'ultimo valore: la risposta si
    // scrive lo stesso, e il nome si chiede se manca.
  }
  return known;
}

/** Se chiedere il nome a chi risponde: il vault firma e Fub non lo conosce ancora. */
export function asksDocName(signer: DocSigner): boolean {
  return signer.mode !== "niente" && signer.name === "";
}

/**
 * Scrive nelle Impostazioni il nome scritto nel filo. Il valore ricordato
 * cambia subito: la risposta lo porta anche se la scrittura non riesce, e
 * l'errore torna a chi l'ha chiesta.
 */
export async function saveDocName(name: string): Promise<void> {
  const clean = cleanSignerName(name);
  known = { ...known, name: clean };
  await api.setSetting(PROFILE_NAME_KEY, clean);
}

/** Le iniziali di un nome: la prima lettera delle prime due parole. */
function initialsOf(name: string): string {
  return name.split(" ").filter(Boolean).slice(0, 2).map((word) => [...word][0]!.toLocaleUpperCase()).join("");
}

/** Il nome che il motore scrive nel file: il nome, le iniziali o `anonymous`. */
export function docSignature(signer: DocSigner, anonymous: string): string {
  const clean = cleanSignerName(signer.name);
  if (signer.mode === "niente" || clean === "") return anonymous;
  return signer.mode === "iniziali" ? initialsOf(clean) : clean;
}

/** Per le prove: dimentica l'ultimo valore letto. */
export function forgetDocSigner(): void {
  known = { name: "", mode: "nome" };
}
