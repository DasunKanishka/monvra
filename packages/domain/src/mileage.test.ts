import { expect, test } from 'vitest';
import { estimateMileageMinor, parseKilometresToMetres } from './mileage.js';

test('parses a decimal kilometre string into integer metres', () => {
  expect(parseKilometresToMetres('1')).toBe(1000);
  expect(parseKilometresToMetres('1.5')).toBe(1500);
  expect(parseKilometresToMetres('0.001')).toBe(1);
});

test('rejects zero, negative, and distances finer than metres', () => {
  expect(() => parseKilometresToMetres('0')).toThrow(
    'Distance must be a positive kilometre decimal',
  );
  expect(() => parseKilometresToMetres('-1')).toThrow(
    'Distance must be a positive kilometre decimal',
  );
  expect(() => parseKilometresToMetres('1.0001')).toThrow(
    'Distance must be a positive kilometre decimal',
  );
});

test('estimates mileage from integer metres and an integer rate per kilometre', () => {
  expect(estimateMileageMinor(1500, 5000)).toBe(7500);
  expect(estimateMileageMinor(1000, 1250)).toBe(1250);
});

test('refuses a mileage estimate that cannot stay in integer minor units', () => {
  expect(() => estimateMileageMinor(1, 1)).toThrow(
    'Mileage estimate must stay in integer minor units',
  );
});
