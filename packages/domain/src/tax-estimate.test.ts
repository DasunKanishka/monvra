import { expect, test } from 'vitest';
import { estimateTax } from './tax-estimate.js';

test('estimates tax from stored relief and integer-basis-point bands', () => {
  const result = estimateTax({
    profitMinor: 2_000_000,
    table: {
      personalReliefMinor: 1_800_000,
      bands: [
        { thresholdMinor: 0, rateBps: 600 },
        { thresholdMinor: 100_000, rateBps: 1200 },
      ],
    },
  });

  expect(result).toEqual({
    status: 'available',
    taxableMinor: 200_000,
    taxMinor: 18_000,
    label: 'estimate',
  });
});

test('returns unavailable when no sourced table exists', () => {
  expect(
    estimateTax({
      profitMinor: 2_000_000,
      table: null,
    }),
  ).toEqual({ status: 'unavailable' });
});

test('returns zero tax when profit does not exceed relief', () => {
  expect(
    estimateTax({
      profitMinor: 1_000_000,
      table: {
        personalReliefMinor: 1_800_000,
        bands: [{ thresholdMinor: 0, rateBps: 600 }],
      },
    }),
  ).toEqual({
    status: 'available',
    taxableMinor: 0,
    taxMinor: 0,
    label: 'estimate',
  });
});
