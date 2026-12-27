import {
  convertBudgetAmount,
  type BudgetFxSnapshot,
  type ConvertedBudgetAmount,
} from './budget-fx.js';

export function convertPlanningAmount(input: {
  amountMinor: number;
  currency: string;
  planningCurrency: string;
  snapshot: BudgetFxSnapshot | null;
}): ConvertedBudgetAmount {
  return convertBudgetAmount({
    amountMinor: input.amountMinor,
    currency: input.currency,
    budgetCurrency: input.planningCurrency,
    snapshot: input.snapshot,
  });
}
