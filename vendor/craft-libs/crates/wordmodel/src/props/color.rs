use super::{Deserialize, Serialize};

/// An sRGB colour: craft-math's, which equations and text share.
pub use craft_math::Rgb;

/// A text colour: automatic (black on light backgrounds, white on dark) or a fixed colour.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Default)]
pub enum TextColor {
    #[default]
    Auto,
    Rgb(Rgb),
}

impl TextColor {
    /// `auto` or `automatic` (any case), or a colour [`Rgb::parse`] reads.
    pub fn parse(s: &str) -> Option<TextColor> {
        if s.eq_ignore_ascii_case("auto") || s.eq_ignore_ascii_case("automatic") { Some(TextColor::Auto) } else { Rgb::parse(s).map(TextColor::Rgb) }
    }
}

impl<'de> Deserialize<'de> for TextColor {
    /// Reads what it writes (`"Auto"`, `{"Rgb": [r, g, b]}`) and also a string [`TextColor::parse`]
    /// reads, so `styles.modify` and `format.set` take the colours `format.color` takes.
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        use serde::de::{Error, Unexpected};
        #[derive(Deserialize)]
        enum Written {
            Auto,
            Rgb(Rgb),
        }
        match serde_json::Value::deserialize(d)? {
            serde_json::Value::String(s) => {
                TextColor::parse(&s).ok_or_else(|| D::Error::invalid_value(Unexpected::Str(&s), &"`auto`, `RRGGBB` or `#RRGGBB`"))
            }
            v => Ok(match serde_json::from_value(v).map_err(D::Error::custom)? {
                Written::Auto => TextColor::Auto,
                Written::Rgb(c) => TextColor::Rgb(c),
            }),
        }
    }
}

/// The name a .docx gives a theme colour (`ST_ThemeColor`, ISO/IEC 29500-1 §17.18.97).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ThemeColorName {
    Dark1,
    Light1,
    Dark2,
    Light2,
    Text1,
    Background1,
    Text2,
    Background2,
    Accent1,
    Accent2,
    Accent3,
    Accent4,
    Accent5,
    Accent6,
    Hyperlink,
    FollowedHyperlink,
}

/// How a theme colour is changed, 255 for not at all. One of the two, as Word writes it: a
/// paragraph holds four of these, and a document up to a million paragraphs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ThemeColorChange {
    /// Lighter (`w:themeTint`).
    Tint(u8),
    /// Darker (`w:themeShade`).
    Shade(u8),
}

/// Where a colour comes from in the theme, beside the colour itself: Word keeps the link, so the
/// text follows a later change of the theme. The colour shown is always the field next to it; a
/// writer puts this back only while it still names that colour.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeColor {
    pub name: ThemeColorName,
    /// The colour scheme's slot the name stands for in this document (dk1, lt1, dk2, lt2,
    /// accent1..6, hlink, folHlink), its colour mapping applied.
    pub slot: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub change: Option<ThemeColorChange>,
    /// The fixed colour the file has beside the theme's, for programs that don't read themes; it
    /// may be a rounding away from the one computed here. `None` for `auto`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fixed: Option<Rgb>,
}

impl ThemeColorName {
    const ALL: [ThemeColorName; 16] = [
        ThemeColorName::Dark1,
        ThemeColorName::Light1,
        ThemeColorName::Dark2,
        ThemeColorName::Light2,
        ThemeColorName::Text1,
        ThemeColorName::Background1,
        ThemeColorName::Text2,
        ThemeColorName::Background2,
        ThemeColorName::Accent1,
        ThemeColorName::Accent2,
        ThemeColorName::Accent3,
        ThemeColorName::Accent4,
        ThemeColorName::Accent5,
        ThemeColorName::Accent6,
        ThemeColorName::Hyperlink,
        ThemeColorName::FollowedHyperlink,
    ];

    /// The name as a .docx writes it.
    pub fn as_str(self) -> &'static str {
        match self {
            ThemeColorName::Dark1 => "dark1",
            ThemeColorName::Light1 => "light1",
            ThemeColorName::Dark2 => "dark2",
            ThemeColorName::Light2 => "light2",
            ThemeColorName::Text1 => "text1",
            ThemeColorName::Background1 => "background1",
            ThemeColorName::Text2 => "text2",
            ThemeColorName::Background2 => "background2",
            ThemeColorName::Accent1 => "accent1",
            ThemeColorName::Accent2 => "accent2",
            ThemeColorName::Accent3 => "accent3",
            ThemeColorName::Accent4 => "accent4",
            ThemeColorName::Accent5 => "accent5",
            ThemeColorName::Accent6 => "accent6",
            ThemeColorName::Hyperlink => "hyperlink",
            ThemeColorName::FollowedHyperlink => "followedHyperlink",
        }
    }

    /// The colour named `s` (`None` for any other value, `none` included).
    pub fn parse(s: &str) -> Option<ThemeColorName> {
        ThemeColorName::ALL.into_iter().find(|n| n.as_str() == s)
    }
}

impl ThemeColor {
    /// The colour this stands for in a theme's colours, its tint or shade applied to the HSL
    /// luminance as Word does.
    pub fn resolve(&self, theme: &[Rgb]) -> Option<Rgb> {
        let c = *theme.get(usize::from(self.slot))?;
        let part = |v: u8| f64::from(v) / 255.0;
        Some(match self.change {
            Some(ThemeColorChange::Tint(t)) => c.with_lum(|l| l * part(t) + (1.0 - part(t))),
            Some(ThemeColorChange::Shade(s)) => c.with_lum(|l| l * part(s)),
            None => c,
        })
    }
}
