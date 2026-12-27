export type HealthFactorId =
  | 'savings_rate'
  | 'emergency_fund'
  | 'debt_to_income'
  | 'budget_adherence'
  | 'cash_flow_stability';

export type HealthFactor = {
  id: HealthFactorId;
  available: boolean;
  resultBasisPoints: number | null;
  inputs: Record<string, number | null>;
};

export type HealthScoreResult = {
  status: 'available' | 'unavailable';
  scoreBasisPoints: number | null;
  factors: HealthFactor[];
};

function assertInteger(value: number, label: string): void {
  if (!Number.isInteger(value)) {
    throw new Error(`${label} must use integer minor units`);
  }
}

function unavailable(
  id: HealthFactorId,
  inputs: Record<string, number | null>,
): HealthFactor {
  return { id, available: false, resultBasisPoints: null, inputs };
}

export function savingsRateFactor(
  incomeMinor: number,
  expenseMinor: number,
): HealthFactor {
  assertInteger(incomeMinor, 'Income');
  assertInteger(expenseMinor, 'Expense');
  const inputs = { incomeMinor, expenseMinor };
  if (incomeMinor === 0) {
    return unavailable('savings_rate', inputs);
  }
  return {
    id: 'savings_rate',
    available: true,
    resultBasisPoints: Math.trunc(
      ((incomeMinor - expenseMinor) * 10000) / incomeMinor,
    ),
    inputs,
  };
}

export function emergencyFundFactor(
  cashAndBankMinor: number,
  averageMonthlyExpenseMinor: number,
  completeMonths: number,
): HealthFactor {
  assertInteger(cashAndBankMinor, 'Cash');
  assertInteger(averageMonthlyExpenseMinor, 'Expense');
  assertInteger(completeMonths, 'Months');
  const coverageHundredthsOfMonth =
    averageMonthlyExpenseMinor === 0
      ? null
      : Math.trunc((cashAndBankMinor * 100) / averageMonthlyExpenseMinor);
  const inputs = {
    cashAndBankMinor,
    averageMonthlyExpenseMinor,
    completeMonths,
    coverageHundredthsOfMonth,
  };
  if (
    completeMonths < 3 ||
    averageMonthlyExpenseMinor === 0 ||
    coverageHundredthsOfMonth === null
  ) {
    return unavailable('emergency_fund', inputs);
  }
  const capped = Math.min(coverageHundredthsOfMonth, 600);
  return {
    id: 'emergency_fund',
    available: true,
    resultBasisPoints: Math.trunc((capped * 10000) / 600),
    inputs,
  };
}

export function debtToIncomeFactor(
  monthlyDebtPaymentMinor: number,
  incomeMinor: number,
): HealthFactor {
  assertInteger(monthlyDebtPaymentMinor, 'Debt payment');
  assertInteger(incomeMinor, 'Income');
  const dtiBasisPoints =
    incomeMinor === 0
      ? null
      : Math.trunc((monthlyDebtPaymentMinor * 10000) / incomeMinor);
  const inputs = { monthlyDebtPaymentMinor, incomeMinor, dtiBasisPoints };
  if (incomeMinor === 0 || dtiBasisPoints === null) {
    return unavailable('debt_to_income', inputs);
  }
  return {
    id: 'debt_to_income',
    available: true,
    resultBasisPoints: Math.max(0, 10000 - dtiBasisPoints),
    inputs,
  };
}

export function budgetAdherenceFactor(
  envelopeRemainingMinor: number[],
  periodOpen: boolean,
): HealthFactor {
  for (const remaining of envelopeRemainingMinor) {
    assertInteger(remaining, 'Envelope remaining');
  }
  const envelopeCount = envelopeRemainingMinor.length;
  const notNegativeCount = envelopeRemainingMinor.filter(
    (remaining) => remaining >= 0,
  ).length;
  const inputs = { envelopeCount, notNegativeCount };
  if (!periodOpen || envelopeCount === 0) {
    return unavailable('budget_adherence', inputs);
  }
  return {
    id: 'budget_adherence',
    available: true,
    resultBasisPoints: Math.trunc((notNegativeCount * 10000) / envelopeCount),
    inputs,
  };
}

export function cashFlowStabilityFactor(
  monthlyNetMinor: number[],
): HealthFactor {
  for (const net of monthlyNetMinor) {
    assertInteger(net, 'Monthly net');
  }
  const stableMonthCount = monthlyNetMinor.filter((net) => net >= 0).length;
  const inputs = {
    completeMonths: monthlyNetMinor.length,
    stableMonthCount,
  };
  if (monthlyNetMinor.length < 3) {
    return unavailable('cash_flow_stability', inputs);
  }
  return {
    id: 'cash_flow_stability',
    available: true,
    resultBasisPoints: Math.trunc((stableMonthCount * 10000) / 3),
    inputs,
  };
}

export function healthScore(factors: HealthFactor[]): HealthScoreResult {
  const available = factors.filter(
    (factor) => factor.available && factor.resultBasisPoints !== null,
  );
  if (available.length === 0) {
    return {
      status: 'unavailable',
      scoreBasisPoints: null,
      factors,
    };
  }
  const total = available.reduce(
    (sum, factor) => sum + (factor.resultBasisPoints ?? 0),
    0,
  );
  return {
    status: 'available',
    scoreBasisPoints: Math.trunc(total / available.length),
    factors,
  };
}
