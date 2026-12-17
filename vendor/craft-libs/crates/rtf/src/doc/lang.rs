//! The document's language as RTF names it: a Windows language id (LCID) in `\deflang`, a BCP 47
//! tag in the model. The common languages, the same ones the `.doc` writer knows.

/// (LCID, tag). For a bare language ("it") [`lcid_of`] takes the first row of that language, so
/// each language's usual region comes first.
const LANGS: &[(u16, &str)] = &[
    (0x0401, "ar-SA"),
    (0x0402, "bg-BG"),
    (0x0403, "ca-ES"),
    (0x0804, "zh-CN"),
    (0x0404, "zh-TW"),
    (0x0405, "cs-CZ"),
    (0x0406, "da-DK"),
    (0x0407, "de-DE"),
    (0x0807, "de-CH"),
    (0x0408, "el-GR"),
    (0x0409, "en-US"),
    (0x0809, "en-GB"),
    (0x0C09, "en-AU"),
    (0x1009, "en-CA"),
    (0x0C0A, "es-ES"),
    (0x040A, "es-ES"),
    (0x080A, "es-MX"),
    (0x380A, "es-UY"),
    (0x580A, "es-419"),
    (0x040B, "fi-FI"),
    (0x040C, "fr-FR"),
    (0x0C0C, "fr-CA"),
    (0x040D, "he-IL"),
    (0x040E, "hu-HU"),
    (0x040F, "is-IS"),
    (0x0410, "it-IT"),
    (0x0810, "it-CH"),
    (0x0411, "ja-JP"),
    (0x0412, "ko-KR"),
    (0x0413, "nl-NL"),
    (0x0414, "nb-NO"),
    (0x0415, "pl-PL"),
    (0x0816, "pt-PT"),
    (0x0416, "pt-BR"),
    (0x0418, "ro-RO"),
    (0x0419, "ru-RU"),
    (0x041A, "hr-HR"),
    (0x041B, "sk-SK"),
    (0x041D, "sv-SE"),
    (0x041E, "th-TH"),
    (0x041F, "tr-TR"),
    (0x0421, "id-ID"),
    (0x0422, "uk-UA"),
    (0x0424, "sl-SI"),
    (0x0425, "et-EE"),
    (0x0426, "lv-LV"),
    (0x0427, "lt-LT"),
    (0x0429, "fa-IR"),
    (0x042A, "vi-VN"),
    (0x0439, "hi-IN"),
    (0x0461, "ne-NP"),
    (0x281A, "sr-Cyrl-RS"),
    (0x241A, "sr-Latn-RS"),
];

/// The tag of a language id, `None` for one not in the table (the neutral 0x0400 and 1024
/// included): the text keeps the model's default.
pub(super) fn tag_of(lcid: u16) -> Option<&'static str> {
    LANGS.iter().find(|(id, _)| *id == lcid).map(|(_, tag)| *tag)
}

/// The language id of a tag (any case, `_` or `-`), or of its language alone ("it" → it-IT);
/// `None` for a language not in the table.
pub(super) fn lcid_of(tag: &str) -> Option<u16> {
    let tag = tag.trim().replace('_', "-");
    if let Some((id, _)) = LANGS.iter().find(|(_, t)| t.eq_ignore_ascii_case(&tag)) {
        return Some(*id);
    }
    let language = tag.split('-').next()?;
    LANGS
        .iter()
        .find(|(_, t)| t.split('-').next().is_some_and(|l| l.eq_ignore_ascii_case(language)))
        .map(|(id, _)| *id)
}
