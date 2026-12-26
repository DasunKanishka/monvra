import { expect, test } from 'vitest';
import { envelopeAvailable, parseAllocationMajorToMinor } from './envelope.js';

test('available amount equals allocated plus rollover minus spent', () => {
  expect(
    envelopeAvailable({
      allocatedMinor: 10000,
      rolloverMinor: 2500,
      spentMinor: 4000,
    }),
  ).toBe(8500);
  expect(
    envelopeAvailable({
      allocatedMinor: 1000,
      rolloverMinor: 0,
      spentMinor: 2500,
    }),
  ).toBe(-1500);
});

test('parses an allocation decimal into integer minor units and allows zero', () => {
  expect(parseAllocationMajorToMinor('25.00', 'LKR')).toBe(2500);
  expect(parseAllocationMajorToMinor('0.00', 'LKR')).toBe(0);
  expect(parseAllocationMajorToMinor('25', 'JPY')).toBe(25);
});

test('rejects a float allocation, leftover fractional digits, and a negative amount', () => {
  expect(() => parseAllocationMajorToMinor('25.001', 'LKR')).toThrow(
    /integer minor units/i,
  );
  expect(() => parseAllocationMajorToMinor('25.0.0', 'LKR')).toThrow(
    /integer minor units/i,
  );
  expect(() => parseAllocationMajorToMinor('-1.00', 'LKR')).toThrow(
    /integer minor units/i,
  );
  expect(() =>
    envelopeAvailable({
      allocatedMinor: 10.5,
      rolloverMinor: 0,
      spentMinor: 0,
    }),
  ).toThrow(/integer minor units/i);
});
