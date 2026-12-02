// Chi firma i commenti e le revisioni dei documenti ricchi: il nome di
// Impostazioni › Profilo (`profile.name`, di questa macchina), come il nome
// utente delle opzioni di Word e i Dati utente di LibreOffice. È lo stesso
// nome che firma i commenti delle note (`markdown/comments/author.ts`).
//
// Il campo Autore del pannello parte da quel nome e lo può cambiare per la
// sessione (`track.ts`). Quando il profilo non ha un nome, il primo nome con
// cui la persona firma un commento o accende la registrazione resta nelle
// Impostazioni: la volta dopo non lo deve riscrivere. Un nome che il profilo
// ha già non si sovrascrive da qui.
//
// L'autorità è il file delle impostazioni: si legge quando si apre un
// documento, mai a ogni battuta.
import { api } from "../../host/ipc";
import { settings } from "../../host/query";
import { reviewAuthor, setReviewAuthor } from "./track";

/// La chiave del nome nel profilo: la stessa delle note.
export const PROFILE_NAME_KEY = "profile.name";

/// Il nome del profilo all'ultima lettura riuscita; `null` prima della prima,
/// o se nessuna è riuscita: allora non si sa se c'è, e non si scrive.
let profile: string | null = null;
let reading: Promise<string> | null = null;

/// Legge il nome del profilo e lo dà alla sessione, se la sessione non ha un
/// autore o ha ancora quello del profilo di prima (il nome è cambiato nelle
/// Impostazioni); un nome scritto nel campo per la sessione resta. Una
/// lettura che non riesce lascia le cose come stanno: il campo resta vuoto e
/// il pannello chiede il nome. Due letture insieme sono una.
export function loadReviewAuthor(): Promise<string> {
  reading ??= (async () => {
    const before = profile;
    try {
      const entries = await settings();
      const value = entries.find((entry) => entry.spec.key === PROFILE_NAME_KEY)?.value;
      profile = typeof value === "string" ? value.trim() : "";
    } catch {
      // Senza impostazioni leggibili vale ciò che la sessione ha già.
    } finally {
      reading = null;
    }
    const now = reviewAuthor();
    if (profile && (now === "" || now === before)) setReviewAuthor(profile);
    return reviewAuthor();
  })();
  return reading;
}

/// Ricorda `name` nel profilo se il profilo, letto, non ne ha uno. Il gesto
/// che firma è già fatto: una scrittura che non riesce non lo disfa, e il
/// nome si richiederà soltanto alla prossima sessione.
export async function rememberReviewAuthor(name: string): Promise<void> {
  const clean = name.trim();
  if (profile !== "" || clean === "") return;
  profile = clean;
  try {
    await api.setSetting(PROFILE_NAME_KEY, clean);
  } catch {
    profile = "";
  }
}

/// Per i test: dimentica il profilo letto e l'autore della sessione.
export function forgetReviewAuthor(): void {
  profile = null;
  reading = null;
  setReviewAuthor("");
}
