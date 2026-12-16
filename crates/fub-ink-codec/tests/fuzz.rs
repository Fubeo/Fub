//! Inchiostro (`fub:ink`) e pennelli (`fub:brush`) guasti
//! (`fub_testkit::fuzz`): leggerli non fa cadere niente, e ciò che si legge
//! si riscrive in un testo che si rilegge uguale e che, riscritto, non cambia.

use fub_ink_codec::{Ink, InkBrush};
use fub_testkit::fuzz::run;

const REPRO: &str = "cargo test -p fub-ink-codec --test fuzz";

#[test]
fn no_broken_ink_breaks_a_property() {
    const SEEDS: &[&str] = &[
        "1 s100 cxypt 7200,14800,128,0 24800,0,0,120",
        "1 s100 cxy 0,0 10,-10 -5,5 3,3",
        "1 s100 cxypt 1,2,3,4",
    ];
    const HOSTILE: &[&[u8]] = &[
        b" ",
        b",",
        b"-",
        b"0",
        b"9007199254740991",
        b"-9007199254740992",
        b"99999999999999999999",
        b"s0",
        b"s1000000",
        b"cxx",
        b"cpxy",
        b"c",
        b"2 ",
        b",,",
        b"+1",
        b"1e3",
        b"\t",
    ];
    let seeds: Vec<&[u8]> = SEEDS.iter().map(|s| s.as_bytes()).collect();
    run(
        "inchiostro guasto",
        REPRO,
        20_000,
        &seeds,
        HOSTILE,
        |input| {
            let Ok(ink) = Ink::decode(&String::from_utf8_lossy(input)) else {
                return Ok(());
            };
            let written = ink.encode();
            let again = Ink::decode(&written)
                .map_err(|e| format!("riscritto non si rilegge: {e:?} ({written})"))?;
            if again != ink {
                return Err(format!("riscritto si rilegge diverso: {written}"));
            }
            if again.encode() != written {
                return Err(format!("riscritto due volte cambia: {written}"));
            }
            Ok(())
        },
    );
}

#[test]
fn no_broken_brush_breaks_a_property() {
    const SEEDS: &[&str] = &[
        "pf1 size=16 thinning=0 smoothing=0.5 streamline=0.5 taperStart=0 taperEnd=0 capStart=0 capEnd=0 sim=1",
        "pf1 size=4",
        "nib1 size=8 tip=round angle=45 thinning=0.2 sim=0 x=1",
        "nib1",
    ];
    const HOSTILE: &[&[u8]] = &[
        b" ",
        b"=",
        b"==",
        b"size=",
        b"size=-1",
        b"size=1e400",
        b"size=NaN",
        b"angle=720",
        b"tip=",
        b"tip=square",
        b"x=",
        b"=1",
        b"pf1",
        b"nib1",
        b"sim=2",
        b"\t",
        b"thinning=1.0000001",
    ];
    let seeds: Vec<&[u8]> = SEEDS.iter().map(|s| s.as_bytes()).collect();
    run("pennelli guasti", REPRO, 20_000, &seeds, HOSTILE, |input| {
        let Ok(brush) = InkBrush::parse(&String::from_utf8_lossy(input)) else {
            return Ok(());
        };
        // Un pennello che non si riscrive com'è lo dice con un errore: va bene.
        let Ok(written) = brush.encode() else {
            return Ok(());
        };
        let again = InkBrush::parse(&written)
            .map_err(|e| format!("riscritto non si rilegge: {e:?} ({written})"))?;
        if again != brush {
            return Err(format!("riscritto si rilegge diverso: {written}"));
        }
        if again.encode().ok().as_deref() != Some(written.as_str()) {
            return Err(format!("riscritto due volte cambia: {written}"));
        }
        Ok(())
    });
}
