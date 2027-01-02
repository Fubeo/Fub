//! Una formula di una riga, dopo quelle da cui dipende.

use std::collections::BTreeSet;

use fub_abi::error::PluginError;
use fub_format_base::formula::{BaseValue, EvalBudget, FormulaErrorCode, RowContext};

use super::{Held, Planned};

/// Valuta la formula `name` e la mette fra quelle della riga, se non c'è già.
pub(super) fn evaluate_formula(
    name: &str,
    plan: &Planned<'_>,
    ctx: &mut RowContext,
    visiting: &mut BTreeSet<String>,
    budget: &mut EvalBudget,
    held: &mut Held,
) -> Result<(), PluginError> {
    if ctx.formulas.contains_key(name) {
        return Ok(());
    }
    if !visiting.insert(name.to_string()) {
        let cycle = BaseValue::Error(FormulaErrorCode::Cycle);
        ctx.formulas.insert(name.to_string(), cycle);
        return Ok(());
    }
    let result = match plan.formulas.get(name) {
        Some(Ok(formula)) => {
            for dependency in &formula.dependencies {
                evaluate_formula(dependency, plan, ctx, visiting, budget, held)?;
            }
            if formula.dependencies.iter().any(|dep| {
                matches!(
                    ctx.formulas.get(dep),
                    Some(BaseValue::Error(FormulaErrorCode::Cycle))
                )
            }) {
                BaseValue::Error(FormulaErrorCode::Cycle)
            } else {
                formula.evaluate(ctx, budget)
            }
        }
        Some(Err(error)) => BaseValue::Error(*error),
        None => BaseValue::Error(FormulaErrorCode::Name),
    };
    visiting.remove(name);
    // Prima di metterlo da parte: molte formule possono rifare lo stesso
    // valore grande nella stessa riga.
    held.keep([&result])?;
    ctx.formulas.insert(name.to_string(), result);
    Ok(())
}
