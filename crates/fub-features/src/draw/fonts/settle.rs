//! Il GPOS e il GSUB di un'istanza: le variazioni sommate nel punto scelto e
//! le varianti di funzione risolte.

use skrifa::raw::tables::layout::{
    Condition as ReadCondition, FeatureVariations as ReadVariations,
};
use skrifa::raw::tables::variations::{DeltaSetIndex, ItemVariationStore};
use skrifa::raw::types::F2Dot14;
use skrifa::raw::{FontRef, TableProvider};
use write_fonts::from_obj::ToOwnedTable;
use write_fonts::tables::gpos::{
    AnchorTable, ExtensionSubtable, Gpos, PairPos, PositionLookup, SinglePos, ValueFormat,
    ValueRecord,
};
use write_fonts::tables::gsub::Gsub;
use write_fonts::tables::layout::{
    Condition, DeviceOrVariationIndex, FeatureList, FeatureVariations,
};
use write_fonts::{dump_table, NullableOffsetMarker, OffsetMarker};

use super::instance::clamp_i16;
use super::weight::copies_small;

// --- il GPOS e il GSUB in un punto ------------------------------------------

/// Il `GPOS` con le variazioni della crenatura e degli attacchi sommate ai
/// valori del punto `coords`, e le `FeatureVariations` risolte. `None` se non
/// c'è niente da cambiare, o se il `GPOS` riscritto non si scrive: allora resta
/// quello di serie, con la crenatura del punto di serie.
pub(super) fn settle_gpos(
    font: &FontRef,
    store: Option<&ItemVariationStore>,
    coords: &[F2Dot14],
) -> Option<Vec<u8>> {
    let read = font.gpos().ok()?;
    let variations = read.feature_variations();
    let has_variations = variations.is_some();
    if store.is_none() && !has_variations {
        return None;
    }
    if let Some(Ok(variations)) = &variations {
        if !readable(variations) {
            return None;
        }
    }
    if !copies_small(read.clone(), read.offset_data().len()) {
        return None;
    }
    let mut gpos: Gpos = read.to_owned_table();
    if let Some(store) = store {
        let delta = |device: &DeviceOrVariationIndex| -> Option<i32> {
            let DeviceOrVariationIndex::VariationIndex(index) = device else {
                return None;
            };
            let index = DeltaSetIndex {
                outer: index.delta_set_outer_index,
                inner: index.delta_set_inner_index,
            };
            Some(store.compute_delta(index, coords).unwrap_or(0))
        };
        for lookup in gpos.lookup_list.lookups.iter_mut() {
            settle_lookup(lookup, &delta);
        }
    }
    let features = std::mem::take(&mut gpos.feature_variations).into_inner();
    settle_features(&mut gpos.feature_list, features, coords);
    dump_table(&gpos).ok()
}

/// Il `GSUB` con le `FeatureVariations` risolte nel punto `coords`, o `None`
/// se non ne ha.
pub(super) fn settle_gsub(font: &FontRef, coords: &[F2Dot14]) -> Option<Vec<u8>> {
    let read = font.gsub().ok()?;
    if !readable(&read.feature_variations()?.ok()?) {
        return None;
    }
    if !copies_small(read.clone(), read.offset_data().len()) {
        return None;
    }
    let mut gsub: Gsub = read.to_owned_table();
    let features = std::mem::take(&mut gsub.feature_variations).into_inner();
    settle_features(&mut gsub.feature_list, features, coords);
    dump_table(&gsub).ok()
}

/// Quante condizioni una dentro l'altra si leggono: chi le copia scende con la
/// pila del programma, e un file ne può annidare centinaia di migliaia.
const MAX_CONDITION_DEPTH: usize = 32;
/// Quante parti si leggono in tutto: più parti possono puntare agli stessi
/// byte, e un file di pochi byte ne descriverebbe miliardi.
const MAX_VARIATION_PARTS: usize = 100_000;

/// Se le `FeatureVariations` stanno nei limiti per copiarle e risolverle. Un
/// carattere vero ne usa poche decine.
fn readable(variations: &ReadVariations) -> bool {
    let data = variations.offset_data();
    let mut parts = 0usize;
    let mut open: Vec<(ReadCondition, usize)> = Vec::new();
    for record in variations.feature_variation_records() {
        parts += 1;
        if let Some(Ok(table)) = record.feature_table_substitution(data) {
            let from = table.offset_data();
            for each in table.substitutions() {
                let lookups = each
                    .alternate_feature(from)
                    .map_or(0, |feature| feature.lookup_list_indices().len());
                parts += 1 + lookups;
                if parts > MAX_VARIATION_PARTS {
                    return false;
                }
            }
        }
        if let Some(Ok(set)) = record.condition_set(data) {
            for condition in set.conditions().iter() {
                parts += 1;
                if parts > MAX_VARIATION_PARTS {
                    return false;
                }
                open.extend(condition.ok().map(|each| (each, 1)));
            }
        }
        while let Some((condition, depth)) = open.pop() {
            let before = open.len();
            let inside = depth + 1;
            match condition {
                ReadCondition::Format1AxisRange(_) | ReadCondition::Format2VariableValue(_) => {}
                ReadCondition::Format3And(all) => {
                    open.extend(all.conditions().iter().flatten().map(|each| (each, inside)));
                }
                ReadCondition::Format4Or(any) => {
                    open.extend(any.conditions().iter().flatten().map(|each| (each, inside)));
                }
                ReadCondition::Format5Negate(not) => {
                    open.extend(not.condition().ok().map(|each| (each, inside)));
                }
            }
            parts += open.len() - before;
            if parts > MAX_VARIATION_PARTS || (open.len() > before && inside > MAX_CONDITION_DEPTH)
            {
                return false;
            }
        }
        if parts > MAX_VARIATION_PARTS {
            return false;
        }
    }
    true
}

/// Sostituisce le funzioni del primo `FeatureVariationRecord` le cui
/// condizioni valgono nel punto `coords`, come fa il motore di composizione.
fn settle_features(
    list: &mut FeatureList,
    variations: Option<FeatureVariations>,
    coords: &[F2Dot14],
) {
    let Some(variations) = variations else {
        return;
    };
    for record in variations.feature_variation_records {
        let holds = record.condition_set.as_ref().is_none_or(|set| {
            set.conditions
                .iter()
                .all(|each| holds(each, coords) == Some(true))
        });
        if !holds {
            continue;
        }
        if let Some(substitution) = record.feature_table_substitution.into_inner() {
            for each in substitution.substitutions {
                if let Some(feature) = list
                    .feature_records
                    .get_mut(usize::from(each.feature_index))
                {
                    feature.feature = each.alternate_feature.into_inner().into();
                }
            }
        }
        return;
    }
}

/// Se una condizione vale nel punto `coords`; `None` se non si sa. Una
/// condizione su un valore che varia (formato 2) non si sa calcolare qui, e
/// nemmeno la sua negazione: chi chiede la prende per falsa.
pub(super) fn holds(condition: &Condition, coords: &[F2Dot14]) -> Option<bool> {
    match condition {
        Condition::Format1AxisRange(range) => {
            let value = coords
                .get(usize::from(range.axis_index))
                .copied()
                .unwrap_or_default();
            Some(range.filter_range_min_value <= value && value <= range.filter_range_max_value)
        }
        Condition::Format2VariableValue(_) => None,
        Condition::Format3And(all) => first(&all.conditions, false, coords),
        Condition::Format4Or(any) => first(&any.conditions, true, coords),
        Condition::Format5Negate(not) => holds(&not.condition, coords).map(|value| !value),
    }
}

/// L'esito di più condizioni insieme: `settles` se una lo dà, che decide da
/// sola; se no il contrario, purché si sappiano tutte.
fn first<const WIDTH: usize>(
    conditions: &[OffsetMarker<Condition, WIDTH>],
    settles: bool,
    coords: &[F2Dot14],
) -> Option<bool> {
    let mut known = true;
    for each in conditions {
        match holds(each, coords) {
            Some(value) if value == settles => return Some(settles),
            Some(_) => {}
            None => known = false,
        }
    }
    known.then_some(!settles)
}

/// Somma le variazioni ai valori di una ricerca del `GPOS`.
fn settle_lookup(
    lookup: &mut PositionLookup,
    delta: &dyn Fn(&DeviceOrVariationIndex) -> Option<i32>,
) {
    match lookup {
        PositionLookup::Single(lookup) => {
            for table in lookup.subtables.iter_mut() {
                settle_single(table, delta);
            }
        }
        PositionLookup::Pair(lookup) => {
            for table in lookup.subtables.iter_mut() {
                settle_pair(table, delta);
            }
        }
        PositionLookup::Cursive(lookup) => {
            for table in lookup.subtables.iter_mut() {
                settle_cursive(table, delta);
            }
        }
        PositionLookup::MarkToBase(lookup) => {
            for table in lookup.subtables.iter_mut() {
                settle_mark_base(table, delta);
            }
        }
        PositionLookup::MarkToLig(lookup) => {
            for table in lookup.subtables.iter_mut() {
                settle_mark_lig(table, delta);
            }
        }
        PositionLookup::MarkToMark(lookup) => {
            for table in lookup.subtables.iter_mut() {
                settle_mark_mark(table, delta);
            }
        }
        PositionLookup::Contextual(_) | PositionLookup::ChainContextual(_) => {}
        PositionLookup::Extension(lookup) => {
            for table in lookup.subtables.iter_mut() {
                match &mut **table {
                    ExtensionSubtable::Single(ext) => settle_single(&mut ext.extension, delta),
                    ExtensionSubtable::Pair(ext) => settle_pair(&mut ext.extension, delta),
                    ExtensionSubtable::Cursive(ext) => settle_cursive(&mut ext.extension, delta),
                    ExtensionSubtable::MarkToBase(ext) => {
                        settle_mark_base(&mut ext.extension, delta)
                    }
                    ExtensionSubtable::MarkToLig(ext) => settle_mark_lig(&mut ext.extension, delta),
                    ExtensionSubtable::MarkToMark(ext) => {
                        settle_mark_mark(&mut ext.extension, delta)
                    }
                    ExtensionSubtable::Contextual(_) | ExtensionSubtable::ChainContextual(_) => {}
                }
            }
        }
    }
}

type Delta<'d> = &'d dyn Fn(&DeviceOrVariationIndex) -> Option<i32>;

fn settle_single(table: &mut SinglePos, delta: Delta) {
    match table {
        SinglePos::Format1(table) => settle_value(&mut table.value_record, delta),
        SinglePos::Format2(table) => {
            for record in table.value_records.iter_mut() {
                settle_value(record, delta);
            }
        }
    }
}

fn settle_pair(table: &mut PairPos, delta: Delta) {
    match table {
        PairPos::Format1(table) => {
            for set in table.pair_sets.iter_mut() {
                for record in set.pair_value_records.iter_mut() {
                    settle_value(&mut record.value_record1, delta);
                    settle_value(&mut record.value_record2, delta);
                }
            }
        }
        PairPos::Format2(table) => {
            for first in table.class1_records.iter_mut() {
                for record in first.class2_records.iter_mut() {
                    settle_value(&mut record.value_record1, delta);
                    settle_value(&mut record.value_record2, delta);
                }
            }
        }
    }
}

fn settle_cursive(table: &mut write_fonts::tables::gpos::CursivePosFormat1, delta: Delta) {
    for record in table.entry_exit_record.iter_mut() {
        settle_anchor(&mut record.entry_anchor, delta);
        settle_anchor(&mut record.exit_anchor, delta);
    }
}

fn settle_marks(marks: &mut write_fonts::tables::gpos::MarkArray, delta: Delta) {
    for record in marks.mark_records.iter_mut() {
        settle_anchor_table(&mut record.mark_anchor, delta);
    }
}

fn settle_mark_base(table: &mut write_fonts::tables::gpos::MarkBasePosFormat1, delta: Delta) {
    settle_marks(&mut table.mark_array, delta);
    for record in table.base_array.base_records.iter_mut() {
        for anchor in record.base_anchors.iter_mut() {
            settle_anchor(anchor, delta);
        }
    }
}

fn settle_mark_lig(table: &mut write_fonts::tables::gpos::MarkLigPosFormat1, delta: Delta) {
    settle_marks(&mut table.mark_array, delta);
    for attach in table.ligature_array.ligature_attaches.iter_mut() {
        for component in attach.component_records.iter_mut() {
            for anchor in component.ligature_anchors.iter_mut() {
                settle_anchor(anchor, delta);
            }
        }
    }
}

fn settle_mark_mark(table: &mut write_fonts::tables::gpos::MarkMarkPosFormat1, delta: Delta) {
    settle_marks(&mut table.mark1_array, delta);
    for record in table.mark2_array.mark2_records.iter_mut() {
        for anchor in record.mark2_anchors.iter_mut() {
            settle_anchor(anchor, delta);
        }
    }
}

fn settle_anchor(anchor: &mut NullableOffsetMarker<AnchorTable>, delta: Delta) {
    if let Some(anchor) = anchor.as_mut() {
        settle_anchor_table(anchor, delta);
    }
}

/// Un attacco con le variazioni sommate alle coordinate. Le tabelle dei pixel
/// (`Device`) restano.
fn settle_anchor_table(anchor: &mut AnchorTable, delta: Delta) {
    let AnchorTable::Format3(anchor) = anchor else {
        return;
    };
    for (value, device) in [
        (&mut anchor.x_coordinate, &mut anchor.x_device),
        (&mut anchor.y_coordinate, &mut anchor.y_device),
    ] {
        if let Some(shift) = device.as_ref().and_then(delta) {
            *value = clamp_i16(i32::from(*value) + shift);
            device.clear();
        }
    }
}

/// Un valore del `GPOS` con le variazioni sommate. Il formato resta quello di
/// tutta la sottotabella, che i valori devono condividere, con in più il campo
/// di ogni variazione: dove c'era soltanto la variazione ora c'è il numero.
fn settle_value(record: &mut ValueRecord, delta: Delta) {
    let mut format = record.format();
    for (value, device, value_bit, device_bit) in [
        (
            &mut record.x_placement,
            &mut record.x_placement_device,
            ValueFormat::X_PLACEMENT,
            ValueFormat::X_PLACEMENT_DEVICE,
        ),
        (
            &mut record.y_placement,
            &mut record.y_placement_device,
            ValueFormat::Y_PLACEMENT,
            ValueFormat::Y_PLACEMENT_DEVICE,
        ),
        (
            &mut record.x_advance,
            &mut record.x_advance_device,
            ValueFormat::X_ADVANCE,
            ValueFormat::X_ADVANCE_DEVICE,
        ),
        (
            &mut record.y_advance,
            &mut record.y_advance_device,
            ValueFormat::Y_ADVANCE,
            ValueFormat::Y_ADVANCE_DEVICE,
        ),
    ] {
        if !format.contains(device_bit) {
            continue;
        }
        format |= value_bit;
        let shift = device.as_ref().and_then(delta);
        if let Some(shift) = shift {
            *value = Some(clamp_i16(i32::from(value.unwrap_or(0)) + shift));
            device.clear();
        } else if value.is_none() {
            *value = Some(0);
        }
    }
    record.set_explicit_value_format(format);
}
