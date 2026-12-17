#!/usr/bin/env bash
# apk-android.sh <target>: l'APK di debug di Fub per <target> (aarch64,
# x86_64), da crates/fub-app. Gradle prende i suoi plugin dalla cache del job
# (mobile.yml) e, quando mancano, da Maven Central e dal portale dei plugin,
# che rispondono a volte 429 («Too Many Requests») ai runner di GitHub: la
# build cade senza colpa del codice. Solo in quel caso si riprova, fino a tre
# volte, aspettando 60 e poi 120 secondi (`APK_ATTESA_S` cambia la base, per
# provarlo); ogni altro errore esce subito col suo codice.
set -uo pipefail

target=${1:?uso: apk-android.sh <target>}
log=${RUNNER_TEMP:-/tmp}/apk-android-$target.log

for tentativo in 1 2 3; do
  cargo tauri android build --debug --apk --target "$target" 2>&1 | tee "$log"
  stato=${PIPESTATUS[0]}
  [ "$stato" -eq 0 ] && exit 0
  if ! grep -q "Received status code 429" "$log"; then exit "$stato"; fi
  [ "$tentativo" -eq 3 ] && break
  attesa=$((tentativo * ${APK_ATTESA_S:-60}))
  echo "::warning::Gradle ha ricevuto 429 da un repository Maven: nuovo tentativo fra $attesa s"
  sleep "$attesa"
done
echo "::error::Gradle ha ricevuto 429 tre volte di fila: i repository Maven rifiutano il runner"
exit 1
