//! La lettura stretta del contenuto di una pagina.
//!
//! Serve a sapere quali risorse un contenuto nomina, e la risposta deve
//! essere certa: chi la usa toglie dal PDF redatto tutto il resto. Perciò qui
//! non si indovina: un operatore che la norma non conosce, una stringa
//! aperta o un nome scritto male sono un errore, e la pagina diventa
//! un'immagine. Il lettore di `lopdf` non basta, perché si ferma al primo
//! pezzo che non capisce senza dirlo.

use flate2::{Decompress, FlushDecompress, Status};
use lopdf::{Dictionary, Document, Object, Stream};

use super::drawable::predictor;
use super::STREAM_MAX;

/// Quanto possono essere annidati gli array e i dizionari di un operando.
const NESTING: usize = 32;

/// Quanti pezzi possono stare negli array di un operatore.
const ITEMS: usize = 100_000;

/// Gli operatori della norma (tabella A.1), meno quelli delle immagini in
/// linea, che si leggono a parte.
const OPERATORS: [&[u8]; 70] = [
    b"b", b"B", b"b*", b"B*", b"BDC", b"BMC", b"BT", b"BX", b"c", b"cm", b"CS", b"cs", b"d", b"d0",
    b"d1", b"Do", b"DP", b"EMC", b"ET", b"EX", b"f", b"F", b"f*", b"G", b"g", b"gs", b"h", b"i",
    b"j", b"J", b"K", b"k", b"l", b"m", b"M", b"MP", b"n", b"q", b"Q", b"re", b"RG", b"rg", b"ri",
    b"s", b"S", b"SC", b"sc", b"SCN", b"scn", b"sh", b"T*", b"Tc", b"Td", b"TD", b"Tf", b"Tj",
    b"TJ", b"TL", b"Tm", b"Tr", b"Ts", b"Tw", b"Tz", b"v", b"w", b"W", b"W*", b"y", b"'", b"\"",
];

/// Un pezzo di contenuto.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum Token {
    /// Un numero, un booleano o `null`: niente che nomini una risorsa.
    Plain,
    Name(Vec<u8>),
    Text(Vec<u8>),
    Array(Vec<Token>),
    /// Un dizionario scritto sul posto. I nomi che contiene non sono risorse.
    Dictionary,
    Operator(&'static [u8]),
    /// Un'immagine in linea, con lo spazio di colore che dichiara.
    Image(Option<Box<Token>>),
}

/// I pezzi di un contenuto, uno per volta.
pub(super) struct Tokens<'b> {
    bytes: &'b [u8],
    at: usize,
    /// Quanti pezzi hanno gli array letti dall'ultimo operatore.
    items: usize,
    /// Quanti byte hanno dato le immagini in linea decompresse fin qui.
    inflated: usize,
}

const fn space(byte: u8) -> bool {
    matches!(byte, 0 | 9 | 10 | 12 | 13 | 32)
}

const fn regular(byte: u8) -> bool {
    !space(byte)
        && !matches!(
            byte,
            b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%'
        )
}

fn hex(byte: u8) -> Option<u8> {
    char::from(byte).to_digit(16).map(|digit| digit as u8)
}

impl<'b> Tokens<'b> {
    pub(super) fn new(bytes: &'b [u8]) -> Tokens<'b> {
        Tokens {
            bytes,
            at: 0,
            items: 0,
            inflated: 0,
        }
    }

    /// Il pezzo dopo, o `None` alla fine.
    pub(super) fn next(&mut self) -> Result<Option<Token>, String> {
        self.skip();
        if self.at == self.bytes.len() {
            return Ok(None);
        }
        let token = self.token(0)?;
        if matches!(token, Token::Operator(_) | Token::Image(_)) {
            self.items = 0;
        }
        Ok(Some(token))
    }

    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.at).copied()
    }

    /// Salta gli spazi e i commenti.
    fn skip(&mut self) {
        while let Some(byte) = self.peek() {
            if byte == b'%' {
                while self.peek().is_some_and(|b| b != b'\n' && b != b'\r') {
                    self.at += 1;
                }
            } else if space(byte) {
                self.at += 1;
            } else {
                break;
            }
        }
    }

    fn broken(&self, what: &str) -> String {
        format!("{what} at byte {} of its content", self.at)
    }

    fn token(&mut self, depth: usize) -> Result<Token, String> {
        if depth > NESTING {
            return Err(self.broken("too many nested operands"));
        }
        match self.peek() {
            Some(b'/') => self.name().map(Token::Name),
            Some(b'(') => self.literal().map(Token::Text),
            Some(b'[') => {
                self.at += 1;
                let mut items = Vec::new();
                loop {
                    self.skip();
                    if self.peek() == Some(b']') {
                        self.at += 1;
                        return Ok(Token::Array(items));
                    }
                    self.items += 1;
                    if self.items > ITEMS {
                        return Err(self.broken("an operand that is too long"));
                    }
                    items.push(self.operand(depth + 1)?);
                }
            }
            Some(b'<') if self.bytes.get(self.at + 1) == Some(&b'<') => {
                self.at += 2;
                loop {
                    self.skip();
                    if self.bytes[self.at..].starts_with(b">>") {
                        self.at += 2;
                        return Ok(Token::Dictionary);
                    }
                    self.name()?;
                    self.skip();
                    self.operand(depth + 1)?;
                }
            }
            Some(b'<') => self.hexadecimal().map(Token::Text),
            Some(byte) if regular(byte) => self.word(),
            _ => Err(self.broken("an unexpected character")),
        }
    }

    /// Un pezzo che non è un operatore né un'immagine.
    fn operand(&mut self, depth: usize) -> Result<Token, String> {
        match self.token(depth)? {
            Token::Operator(_) | Token::Image(_) => Err(self.broken("an operator in an operand")),
            token => Ok(token),
        }
    }

    fn name(&mut self) -> Result<Vec<u8>, String> {
        if self.peek() != Some(b'/') {
            return Err(self.broken("a missing name"));
        }
        self.at += 1;
        let mut name = Vec::new();
        while let Some(byte) = self.peek().filter(|byte| regular(*byte)) {
            self.at += 1;
            if byte == b'#' {
                let digit = |at: usize| self.bytes.get(at).copied().and_then(hex);
                let (Some(high), Some(low)) = (digit(self.at), digit(self.at + 1)) else {
                    return Err(self.broken("a malformed name"));
                };
                self.at += 2;
                name.push(high << 4 | low);
            } else {
                name.push(byte);
            }
        }
        Ok(name)
    }

    fn literal(&mut self) -> Result<Vec<u8>, String> {
        let mut text = Vec::new();
        let mut open = 0usize;
        while let Some(byte) = self.peek() {
            self.at += 1;
            match byte {
                b'(' => {
                    open += 1;
                    if open > 1 {
                        text.push(byte);
                    }
                }
                b')' => {
                    open -= 1;
                    if open == 0 {
                        return Ok(text);
                    }
                    text.push(byte);
                }
                b'\\' => self.escape(&mut text),
                _ => text.push(byte),
            }
        }
        Err(self.broken("an unfinished string"))
    }

    fn escape(&mut self, text: &mut Vec<u8>) {
        let Some(byte) = self.peek() else {
            return;
        };
        self.at += 1;
        match byte {
            b'n' => text.push(b'\n'),
            b'r' => text.push(b'\r'),
            b't' => text.push(b'\t'),
            b'b' => text.push(8),
            b'f' => text.push(12),
            // A capo dopo la barra: la stringa continua.
            b'\n' => {}
            b'\r' => {
                if self.peek() == Some(b'\n') {
                    self.at += 1;
                }
            }
            b'0'..=b'7' => {
                let mut code = u32::from(byte - b'0');
                for _ in 0..2 {
                    let Some(digit) = self.peek().filter(|b| (b'0'..=b'7').contains(b)) else {
                        break;
                    };
                    self.at += 1;
                    code = code * 8 + u32::from(digit - b'0');
                }
                text.push((code & 0xFF) as u8);
            }
            other => text.push(other),
        }
    }

    fn hexadecimal(&mut self) -> Result<Vec<u8>, String> {
        self.at += 1;
        let mut digits = Vec::new();
        while let Some(byte) = self.peek() {
            self.at += 1;
            if byte == b'>' {
                return Ok(digits
                    .chunks(2)
                    .map(|pair| pair[0] << 4 | pair.get(1).copied().unwrap_or(0))
                    .collect());
            }
            match hex(byte) {
                Some(digit) => digits.push(digit),
                None if space(byte) => {}
                None => break,
            }
        }
        Err(self.broken("a malformed string"))
    }

    fn word(&mut self) -> Result<Token, String> {
        let start = self.at;
        while self.peek().is_some_and(regular) {
            self.at += 1;
        }
        let word = &self.bytes[start..self.at];
        if matches!(word, b"true" | b"false" | b"null") {
            return Ok(Token::Plain);
        }
        // Un numero scritto male (`--5`, `1.2.3`) i lettori lo aggiustano
        // ognuno a modo suo, ma nessuno ne fa un nome.
        if word
            .iter()
            .all(|b| b.is_ascii_digit() || matches!(b, b'+' | b'-' | b'.'))
        {
            return Ok(Token::Plain);
        }
        if word == b"BI" {
            return self.image();
        }
        OPERATORS
            .iter()
            .find(|operator| **operator == word)
            .map(|operator| Token::Operator(operator))
            .ok_or_else(|| self.broken("an unknown operator"))
    }

    /// Un'immagine in linea: le chiavi, `ID`, i dati ed `EI`.
    fn image(&mut self) -> Result<Token, String> {
        let mut image = Inline::default();
        loop {
            self.skip();
            if self.bytes[self.at..].starts_with(b"ID") {
                self.at += 2;
                break;
            }
            let key = self.name()?;
            self.skip();
            let start = self.at;
            let value = self.operand(1)?;
            let raw = &self.bytes[start..self.at];
            let number = || {
                std::str::from_utf8(raw)
                    .ok()
                    .and_then(|raw| raw.parse().ok())
            };
            match key.as_slice() {
                b"W" | b"Width" => image.width = number(),
                b"H" | b"Height" => image.height = number(),
                b"BPC" | b"BitsPerComponent" => image.bits = number(),
                b"IM" | b"ImageMask" => image.stencil = raw == b"true",
                b"CS" | b"ColorSpace" => image.space = Some(Box::new(value)),
                b"F" | b"Filter" => {
                    let first = match value {
                        Token::Array(items) => items.into_iter().next(),
                        Token::Plain if raw == b"null" => None,
                        other => Some(other),
                    };
                    image.filter = match first {
                        None => None,
                        Some(Token::Name(name)) => Some(name),
                        Some(_) => return Err(self.broken("a malformed inline image")),
                    };
                }
                _ => {}
            }
        }
        if !self.peek().is_some_and(space) {
            return Err(self.broken("a malformed inline image"));
        }
        self.at += 1;
        self.at = self
            .data_end(&image)
            .ok_or_else(|| self.broken("an inline image without a certain end"))?;
        Ok(Token::Image(image.space))
    }

    /// Dove finisce, `EI` compreso, un'immagine in linea i cui dati cominciano
    /// qui.
    ///
    /// La fine la dicono i dati stessi: la lunghezza se non sono compressi, il
    /// segno di fine del loro filtro altrimenti. Per i filtri che non si
    /// leggono qui vale il primo `EI` che si trova, e solo se è certo. Non se
    /// ne cerca mai uno più avanti: quello che sta in mezzo potrebbe essere
    /// contenuto, e andrebbe perso senza che nessuno lo sappia.
    fn data_end(&mut self, image: &Inline) -> Option<usize> {
        let start = self.at;
        let data = &self.bytes[start..];
        match image.filter.as_deref() {
            None => {
                // Dopo `ID` c'è uno spazio, ma un a capo può averne due.
                let twice = self.bytes[start - 1] == b'\r' && data.first() == Some(&b'\n');
                let mut found = None;
                for components in image.components()? {
                    let length = image.length(components)?;
                    for skipped in 0..=usize::from(twice) {
                        let Some(end) = start
                            .checked_add(skipped)
                            .and_then(|at| at.checked_add(length))
                            .and_then(|at| self.image_end(at))
                        else {
                            continue;
                        };
                        if found.is_some_and(|other| other != end) {
                            return None;
                        }
                        found = Some(end);
                    }
                }
                found
            }
            Some(b"AHx" | b"ASCIIHexDecode") => {
                let end = data.iter().position(|b| hex(*b).is_none() && !space(*b))?;
                (data[end] == b'>').then(|| self.image_end(start + end + 1))?
            }
            Some(b"A85" | b"ASCII85Decode") => {
                let end = data.iter().position(|b| *b == b'~')?;
                let stopped = data[..end].split(|b| space(*b)).any(|word| word == b"EI");
                (!stopped && data.get(end + 1) == Some(&b'>'))
                    .then(|| self.image_end(start + end + 2))?
            }
            Some(b"Fl" | b"FlateDecode") => {
                let left = STREAM_MAX.checked_sub(self.inflated)?;
                // Anche un'immagine vuota costa.
                self.inflated += 256;
                let (_, read) = inflated(data, true, left, &mut self.inflated).ok()?;
                self.image_end(start + read)
            }
            Some(b"RL" | b"RunLengthDecode") => {
                let mut at = start;
                loop {
                    let run = usize::from(*self.bytes.get(at)?);
                    match run {
                        128 => return self.image_end(at + 1),
                        0..128 => at += run + 2,
                        _ => at += 2,
                    }
                }
            }
            Some(b"LZW" | b"LZWDecode" | b"DCT" | b"DCTDecode" | b"CCF" | b"CCITTFaxDecode") => {
                let end = data.windows(2).enumerate().find_map(|(at, pair)| {
                    (pair == b"EI" && data.get(at + 2).is_none_or(|b| !regular(*b))).then_some(at)
                })?;
                let text = |b: &u8| space(*b) && *b != 0 || (0x20..0x7F).contains(b);
                let certain =
                    end > 0 && space(data[end - 1]) && data[end + 2..].iter().take(16).all(text);
                certain.then_some(start + end + 2)
            }
            Some(_) => None,
        }
    }

    /// Dove finisce l'`EI` che chiude dei dati finiti in `at`.
    fn image_end(&self, mut at: usize) -> Option<usize> {
        while self.bytes.get(at).copied().is_some_and(space) {
            at += 1;
        }
        let closed = self.bytes.get(at..)?.starts_with(b"EI")
            && self.bytes.get(at + 2).is_none_or(|b| !regular(*b));
        closed.then_some(at + 2)
    }
}

/// Le chiavi di un'immagine in linea che dicono quanto sono lunghi i dati.
#[derive(Default)]
struct Inline {
    width: Option<usize>,
    height: Option<usize>,
    bits: Option<usize>,
    stencil: bool,
    space: Option<Box<Token>>,
    filter: Option<Vec<u8>>,
}

impl Inline {
    /// Quante componenti può avere un punto: uno spazio di colore con un nome
    /// sta fra le risorse, che qui non si conoscono.
    fn components(&self) -> Option<std::ops::RangeInclusive<usize>> {
        if self.stencil {
            return Some(1..=1);
        }
        let name = match self.space.as_deref()? {
            Token::Name(name) => name,
            Token::Array(items) => match items.first()? {
                Token::Name(name) if matches!(name.as_slice(), b"I" | b"Indexed") => name,
                _ => return None,
            },
            _ => return None,
        };
        Some(match name.as_slice() {
            b"G" | b"DeviceGray" | b"I" | b"Indexed" => 1..=1,
            b"RGB" | b"DeviceRGB" => 3..=3,
            b"CMYK" | b"DeviceCMYK" => 4..=4,
            _ => 1..=32,
        })
    }

    fn length(&self, components: usize) -> Option<usize> {
        let bits = if self.stencil { 1 } else { self.bits? };
        self.width?
            .checked_mul(bits)?
            .checked_mul(components)?
            .div_ceil(8)
            .checked_mul(self.height?)
    }
}

/// I byte di un contenuto, decompressi per intero: un filtro che non si
/// conosce, dati troncati o troppo grandi sono un errore. A `spent` si
/// aggiunge quanti byte sono usciti dai filtri, anche se finisce male.
pub(super) fn decoded(
    doc: &Document,
    stream: &Stream,
    spent: &mut usize,
) -> Result<Vec<u8>, String> {
    if stream.dict.has(b"F") {
        return Err("its content is in another file".to_string());
    }
    if stream.dict.has(b"DP") {
        return Err("its content has a filter written in two ways".to_string());
    }
    let items = |key: &[u8]| -> Result<Vec<&Object>, String> {
        let Ok(value) = stream.dict.get(key) else {
            return Ok(Vec::new());
        };
        let resolved = |value| {
            doc.dereference(value)
                .map(|(_, value)| value)
                .map_err(|_| "its content has a missing filter".to_string())
        };
        match resolved(value)? {
            Object::Null => Ok(Vec::new()),
            Object::Array(items) => items.iter().map(resolved).collect(),
            other => Ok(vec![other]),
        }
    };
    let params = items(b"DecodeParms")?;
    if stream.content.len() > STREAM_MAX {
        return Err("its content is too large".to_string());
    }
    let mut data = stream.content.clone();
    *spent += data.len();
    for (index, filter) in items(b"Filter")?.into_iter().enumerate() {
        let filter = filter
            .as_name()
            .map_err(|_| "its content has a malformed filter".to_string())?;
        let params = params.get(index).and_then(|value| value.as_dict().ok());
        if let Some(params) = params {
            // Chi legge prepara una riga prima di guardare i dati.
            predictor(doc, params)?;
        }
        data = if filter == b"FlateDecode" {
            if params.is_some_and(|dict| dict.get(b"Predictor").is_ok_and(|p| *p != 1.into())) {
                return Err("its content has a filter for images".to_string());
            }
            inflated(&data, true, STREAM_MAX, spent)?.0
        } else {
            let mut dict = Dictionary::new();
            dict.set("Filter", Object::Name(filter.to_vec()));
            if let Some(params) = params {
                dict.set("DecodeParms", params.clone());
            }
            // Quanto è uscito prima di un errore non si sa: vale il massimo
            // che questi filtri possono dare.
            let most = data.len().saturating_mul(2048).min(STREAM_MAX);
            let out = Stream::new(dict, data).decompressed_content_with_limit(STREAM_MAX);
            *spent += out.as_ref().map_or(most, Vec::len);
            out.map_err(|_| "its content cannot be decompressed".to_string())?
        };
        if data.len() > STREAM_MAX {
            return Err("its content is too large".to_string());
        }
    }
    Ok(data)
}

/// `data` decompresso fino alla sua fine: un flusso interrotto non vale come
/// un flusso più corto. Con `zlib` ha anche l'intestazione e la somma di
/// controllo. Con i byte dice quanti ne ha letti; a `spent` si
/// aggiungono quelli usciti.
pub(super) fn inflated(
    data: &[u8],
    zlib: bool,
    limit: usize,
    spent: &mut usize,
) -> Result<(Vec<u8>, usize), String> {
    let mut decoder = Decompress::new(zlib);
    let mut out = Vec::new();
    loop {
        if out.len() > limit {
            return Err("its content is too large".to_string());
        }
        out.reserve(data.len().clamp(4096, 1 << 20));
        let before = (decoder.total_in(), out.len());
        let rest = &data[usize::try_from(before.0).unwrap_or(data.len())..];
        let status = decoder.decompress_vec(rest, &mut out, FlushDecompress::None);
        *spent += out.len() - before.1;
        match status {
            Ok(Status::StreamEnd) if out.len() <= limit => {
                return Ok((
                    out,
                    usize::try_from(decoder.total_in()).unwrap_or(data.len()),
                ));
            }
            Ok(_) if (decoder.total_in(), out.len()) != before => {}
            _ => return Err("its content is damaged".to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::dictionary;

    fn tokens(content: &[u8]) -> Result<Vec<Token>, String> {
        let mut tokens = Tokens::new(content);
        let mut out = Vec::new();
        while let Some(token) = tokens.next()? {
            out.push(token);
        }
        Ok(out)
    }

    #[test]
    fn names_strings_and_operators_are_read_as_written() {
        let name = |text: &str| Token::Name(text.as_bytes().to_vec());
        let text = |text: &[u8]| Token::Text(text.to_vec());
        assert_eq!(
            tokens(b"/F#31 12 Tf[(a\\(b\\051(c))-3<4 1 5>]TJ % /No Do\n/X Do").unwrap(),
            vec![
                name("F1"),
                Token::Plain,
                Token::Operator(b"Tf"),
                Token::Array(vec![text(b"a(b)(c)"), Token::Plain, text(b"AP")]),
                Token::Operator(b"TJ"),
                name("X"),
                Token::Operator(b"Do"),
            ]
        );
        assert_eq!(
            tokens(b"/Span <</A [/B <</C (d)>>]>> BDC").unwrap(),
            vec![name("Span"), Token::Dictionary, Token::Operator(b"BDC")]
        );
        assert_eq!(tokens(b"(\\101\\7\\\n\\q)").unwrap(), vec![text(b"A\x07q")]);
    }

    #[test]
    fn an_inline_image_ends_at_its_end() {
        let image = |space: Option<&str>| {
            Token::Image(space.map(|name| Box::new(Token::Name(name.as_bytes().to_vec()))))
        };
        let deflated = {
            let mut stream = Stream::new(Dictionary::new(), vec![b'E'; 100]);
            stream.compress().unwrap();
            stream.content
        };
        let compressed = [b"BI /F [/Fl] ID ".as_slice(), &deflated, b"\nEI Q"].concat();
        for (content, space) in [
            // Senza filtro la lunghezza si calcola: 6 byte, e ` EI ` è un dato.
            (
                b"BI /W 2 /H 1 /BPC 8 /CS /RGB ID EI\x80 EI\nEI Q".as_slice(),
                Some("RGB"),
            ),
            (b"BI /W 1 /H 1 /BPC 8 /CS /Cs1 ID abc\nEI Q", Some("Cs1")),
            (b"BI /W 9 /H 2 /IM true ID abcdEI Q", None),
            (
                b"BI /W 1 /H 1 /BPC 8 /CS /RGB ID\r\nabc\r\nEI Q",
                Some("RGB"),
            ),
            (b"BI /F /AHx ID 0 0>EI Q", None),
            (b"BI /F /A85 ID 9jqo~>\nEI Q", None),
            (b"BI /F /RL ID \x03 EI \xF0a\x80EI Q", None),
            (b"BI /F /DCT ID \xFF\xD8 xEIx\nEI Q", None),
            (&compressed, None),
        ] {
            assert_eq!(
                tokens(content),
                Ok(vec![image(space), Token::Operator(b"Q")]),
                "{}",
                content.escape_ascii()
            );
        }
        for content in [
            b"BI /W 2 ID dati".as_slice(),
            b"BI /W 2 /H 1 /BPC 8 /CS /G ID a\nEI Q /F Do BI /W 1 ID a\nEI",
            b"BI /W 1 /H 1 /BPC 8 ID a\nEI Q",
            b"BI /F /AHx ID 0x>\nEI Q",
            b"BI /F /A85 ID a\nEI Q ~>\nEI Q",
            b"BI /F /RL ID \x05a",
            b"BI /F /Fl ID a\nEI Q",
            b"BI /F /DCT ID aEI Q a\nEI Q",
            b"BI /F /DCT ID a\nEI \x80\x90",
            b"BI /F /Boh ID a\nEI Q",
            // Due lunghezze possibili, e due fini diverse.
            b"BI /W 1 /H 1 /BPC 8 /CS /Cs1 ID a EI EI Q",
        ] {
            assert!(tokens(content).is_err(), "{}", content.escape_ascii());
        }
    }

    #[test]
    fn what_is_not_certain_is_an_error() {
        for content in [
            b"boh".as_slice(),
            b"Qq",
            b"(aperta",
            b"<4x>",
            b"/A#g",
            b"[1 2",
            b"[q]",
            b"<</A>>",
            b")",
            b"{",
        ] {
            assert!(tokens(content).is_err(), "{content:?}");
        }
        assert!(tokens(&[b'['; 5000]).is_err());
        assert!(tokens(&[b"[".as_slice(), &b"1 ".repeat(ITEMS + 1), b"]"].concat()).is_err());
    }

    #[test]
    fn a_content_is_decompressed_whole_or_not_at_all() {
        let doc = Document::with_version("1.7");
        let mut stream = Stream::new(Dictionary::new(), b"q Q ".repeat(100));
        stream.compress().unwrap();
        assert_eq!(decoded(&doc, &stream, &mut 0).unwrap(), b"q Q ".repeat(100));
        stream.content.truncate(stream.content.len() - 6);
        assert!(decoded(&doc, &stream, &mut 0).is_err());
        let filter = |filter: &str, content: &[u8]| {
            decoded(
                &doc,
                &Stream::new(dictionary! { "Filter" => filter }, content.to_vec()),
                &mut 0,
            )
        };
        assert_eq!(filter("ASCIIHexDecode", b"71 20 51>").unwrap(), b"q Q");
        assert!(filter("DCTDecode", b"q Q").is_err());
        let external = Stream::new(
            dictionary! { "F" => Object::string_literal("altro") },
            b"q".to_vec(),
        );
        assert!(decoded(&doc, &external, &mut 0).is_err());
    }
}
