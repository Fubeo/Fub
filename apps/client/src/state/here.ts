// Lo stato di vista del vault aperto quando si chiede. Una scelta che aspetta
// il suo turno in una fila, o una scrittura dopo una lettura, finisce nel vault
// in cui è stata fatta anche se intanto la finestra è passata a un altro.
import { api } from "../host/ipc";
import { openVaultRoot, vaultArg } from "./store";

export interface VaultViewState {
  read<T>(key: string): Promise<T | null>;
  write(key: string, value: unknown): Promise<void>;
}

/// Si prende quando la scelta nasce, prima di ogni attesa.
export function viewStateHere(): VaultViewState {
  const vault = vaultArg(openVaultRoot());
  return {
    read: <T>(key: string) => api.viewState<T>(key, ...vault),
    write: (key, value) => api.setViewState(key, value, ...vault),
  };
}
