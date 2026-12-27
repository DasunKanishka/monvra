export type TaxBand = {
  thresholdMinor: number;
  rateBps: number;
};

export type TaxRateTable = {
  personalReliefMinor: number;
  bands: TaxBand[];
};

export type TaxEstimateResult =
  | { status: 'unavailable' }
  | {
      status: 'available';
      taxableMinor: number;
      taxMinor: number;
      label: 'estimate';
    };

export function estimateTax(input: {
  profitMinor: number;
  table: TaxRateTable | null;
}): TaxEstimateResult {
  if (!input.table) {
    return { status: 'unavailable' };
  }
  if (
    !Number.isInteger(input.profitMinor) ||
    !Number.isInteger(input.table.personalReliefMinor) ||
    input.table.personalReliefMinor < 0 ||
    input.table.bands.length === 0
  ) {
    throw new Error('Tax estimate must use integer minor units');
  }

  const taxableMinor = Math.max(
    0,
    input.profitMinor - input.table.personalReliefMinor,
  );
  const bands = [...input.table.bands].sort(
    (left, right) => left.thresholdMinor - right.thresholdMinor,
  );
  let taxMinor = 0;
  for (let index = 0; index < bands.length; index += 1) {
    const band = bands[index]!;
    if (
      !Number.isInteger(band.thresholdMinor) ||
      band.thresholdMinor < 0 ||
      !Number.isInteger(band.rateBps) ||
      band.rateBps < 0
    ) {
      throw new Error('Tax estimate must use integer minor units');
    }
    const nextThreshold =
      bands[index + 1]?.thresholdMinor ?? Number.POSITIVE_INFINITY;
    if (taxableMinor <= band.thresholdMinor) {
      break;
    }
    const sliceEnd = Math.min(taxableMinor, nextThreshold);
    const slice = sliceEnd - band.thresholdMinor;
    taxMinor += Math.trunc((slice * band.rateBps) / 10_000);
  }

  return {
    status: 'available',
    taxableMinor,
    taxMinor,
    label: 'estimate',
  };
}

export function yearOfAssessmentRange(yearOfAssessment: string): {
  fromOn: string;
  toOn: string;
} {
  const match = /^(\d{4})\/(\d{4})$/.exec(yearOfAssessment);
  if (!match) {
    throw new Error('Year of assessment must look like 2026/2027');
  }
  const startYear = Number(match[1]);
  const endYear = Number(match[2]);
  if (endYear !== startYear + 1) {
    throw new Error('Year of assessment must look like 2026/2027');
  }
  return {
    fromOn: `${startYear}-04-01`,
    toOn: `${endYear}-03-31`,
  };
}
