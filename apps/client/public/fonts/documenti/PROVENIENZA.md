# Provenienza dei caratteri gemelli

I caratteri con le stesse larghezze di quelli di Word: un documento scritto con
Calibri, Cambria, Arial, Times New Roman o Courier New va a capo come in Word
anche dove quei caratteri non ci sono. Li usa `editors/documenti/fonts/twins.ts`,
che li scarica soltanto quando un documento li chiede. Non si modificano: sono
i file delle fonti qui sotto, byte per byte.

| Famiglia | Gemello di | Fonte | Versione | Licenza |
|---|---|---|---|---|
| Carlito | Calibri | `https://github.com/google/fonts/tree/605c9f29dd5770762bd7ee8ea8ac4ae7664b2b7b/ofl/carlito` | commit `605c9f29dd57` (2026-11-04) | SIL OFL 1.1, `OFL-Carlito.txt` |
| Caladea | Cambria | `https://github.com/google/fonts/tree/13c010f766052c13fa9cc8c656008cee55fb4775/ofl/caladea` | commit `13c010f76605` (2026-05-27) | SIL OFL 1.1, `OFL-Caladea.txt` |
| Liberation Sans, Serif, Mono | Arial e Helvetica, Times New Roman, Courier New | `https://github.com/liberationfonts/liberation-fonts/files/7261482/liberation-fonts-ttf-2.1.5.tar.gz` (dalla pagina della versione 2.1.5) | 2.1.5 (2021-09-30); l'archivio ha sha256 `7191c669bf38899f73a2094ed00f7b800553364f90e2637010a69c0e268f25d0` | SIL OFL 1.1, `OFL-Liberation.txt` (il `LICENSE` dell'archivio) |

Scaricati il 2026-12-14. Le licenze le ha approvate il manutentore per il piano
`cornice-office` (`PLAN-ui/bozza/SCELTE.md`).

## Impronte

| File | Famiglia | sha256 |
|---|---|---|
| `Carlito-Regular.ttf` | Carlito | `f6418f708baede9789daef5d458c0f53d2a888af9820e8062934e504fedc6595` |
| `Carlito-Bold.ttf` | Carlito | `bb5d20f79b82599ec72983597437373a80f2d2085fa91fc144fd74e876a594db` |
| `Carlito-Italic.ttf` | Carlito | `0b019225e58d702bfedcbd35c21696769f8ee115cb6343f84c2f240312450d1c` |
| `Carlito-BoldItalic.ttf` | Carlito | `b32928186c119599e03ca6a1ffc680fdcb7fac95772f4b95d989cf6cd3861517` |
| `Caladea-Regular.ttf` | Caladea | `f1e899278b7b4491aba5b6a8253c4b04c050cc59b21865be5c37559a775153cd` |
| `Caladea-Bold.ttf` | Caladea | `ae3cb2dcbc925809dd29d2a44e9802211cab66be541bacbfc9c08c74b27c3742` |
| `Caladea-Italic.ttf` | Caladea | `4359a8e24f748b6447b1ff6d7a174febe70961d29f8bb8634b56dacd740a3deb` |
| `Caladea-BoldItalic.ttf` | Caladea | `ccabaa7b7e2fdf253d2b1a5fa699dd8a3df8d835a9eb285ad82631a677eb76c0` |
| `LiberationSans-Regular.ttf` | Liberation Sans | `76d04c18ea243f426b7de1f3ad208e927008f961dc5945e5aad352d0dfde8ee8` |
| `LiberationSans-Bold.ttf` | Liberation Sans | `788abee4c806d660e8aee46689dd8540cd4bb98da03dcc9d171ce3efd99a9173` |
| `LiberationSans-Italic.ttf` | Liberation Sans | `e5bae5c4cde31f22142753855f4f8fb86da6ff39955ed3c0a11248b0d16948b0` |
| `LiberationSans-BoldItalic.ttf` | Liberation Sans | `698da70fc191cc5f33ad4d6d3fe830fe4624b898ea2e3169955928b7c491f1ee` |
| `LiberationSerif-Regular.ttf` | Liberation Serif | `058ea80864aef09a23f45cbec2bb5400bc3dfbdea01c3f10538a21fcb497fb74` |
| `LiberationSerif-Bold.ttf` | Liberation Serif | `d754ba427cfe0bca54ae052384baa8f842da5bd6550ad4da024ac441e7a7d5ce` |
| `LiberationSerif-Italic.ttf` | Liberation Serif | `0e3dea9f8d613e006ccfa62201f33e265d19167bd0907725c3e145368b04fc2e` |
| `LiberationSerif-BoldItalic.ttf` | Liberation Serif | `f17db8af71e24d2066b587546021d4f0b296be389512b658dec3c09affeb11a7` |
| `LiberationMono-Regular.ttf` | Liberation Mono | `f2b83c763e8afd21709333370bed4774337fae82267937e2b5aea7e2fbd922c1` |
| `LiberationMono-Bold.ttf` | Liberation Mono | `bd62a0672d0b9b6710b01df434c80ad54fa5f0835207eb7b17b7a761463067bb` |
| `LiberationMono-Italic.ttf` | Liberation Mono | `605c01c711b44480a7508d349dfbf3264e81fa43d69e61cfa7d10b86e764c4d1` |
| `LiberationMono-BoldItalic.ttf` | Liberation Mono | `79451f3c09fe25116098853b7a2ca6e2436220ccc11af022979adbcf195be130` |

Per verificarle: `sha256sum *.ttf` dalla cartella, e confrontare con la tabella.
