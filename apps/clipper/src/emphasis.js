/* Fub Clipper — emphasis.js
 * Il segno del corsivo accanto a una parola. Gemello di `italic_marks` in
 * `crates/fub-importers/src/html/style.rs`, con i casi comuni in
 * `tests/fixtures/convert-parity.json`. UMD, puro.
 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.FubEmphasis = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var MARKERS = ["**", "_", "~~", "=="];
  var WORD_START = /^[\p{Alphabetic}\p{N}]/u;
  var WORD_END = /[\p{Alphabetic}\p{N}]$/u;

  // Dentro una parola `_` non apre né chiude un corsivo: resterebbe scritto
  // nella nota. Lì diventa `*`, nei pezzi di `out` da `from` in poi. Un `_`
  // del testo ha già la sua barra, quindi un pezzo `_` è sempre un segno.
  function italicMarks(out, from) {
    var open = [false, false, false, false];
    var start = -1;
    var closed = -1;
    var inWord = false;
    var afterWord = false;
    for (var i = from; i < out.length; i++) {
      var piece = out[i];
      var slot = MARKERS.indexOf(piece);
      if (slot === -1) {
        if (piece === "") continue;
        if (closed !== -1 && WORD_START.test(piece)) out[start] = out[closed] = "*";
        closed = -1;
        afterWord = WORD_END.test(piece.slice(-2));
        continue;
      }
      open[slot] = !open[slot];
      if (open[slot]) {
        closed = -1;
        if (slot === 1) {
          start = i;
          inWord = afterWord;
        }
      } else {
        if (slot === 1 && inWord) out[start] = out[i] = "*";
        else if (slot === 1) closed = i;
        afterWord = false;
      }
    }
  }

  return { MARKERS: MARKERS, italicMarks: italicMarks };
});
