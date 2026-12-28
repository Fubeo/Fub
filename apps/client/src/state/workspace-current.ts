// Il workspace applicato per ultimo in questa sessione, non una verità
// persistita; vive da solo, senza DOM, così il lanciatore può leggerlo già al
// primo disegno.

let currentId: string | null = null;
let lastLoadedId: string | null = null;

export function currentWorkspaceId(): string | null {
  return currentId;
}

export function lastLoadedWorkspaceId(): string | null {
  return lastLoadedId;
}

export function setCurrentWorkspace(id: string | null): void {
  currentId = id;
  if (id) lastLoadedId = id;
}

export function clearCurrentWorkspace(): void {
  currentId = null;
}

export function forgetWorkspaces(): void {
  currentId = null;
  lastLoadedId = null;
}
