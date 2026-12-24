import { expect, test } from 'vitest';
import { rolloverMinor } from './budget-rollover.js';

test('rollover none carries nothing', () => {
  expect(rolloverMinor('none', 2500)).toBe(0);
  expect(rolloverMinor('none', -1500)).toBe(0);
});

test('positive rollover carries leftover and drops overspend', () => {
  expect(rolloverMinor('positive', 2500)).toBe(2500);
  expect(rolloverMinor('positive', -1500)).toBe(0);
});

test('positive and negative rollover carries leftover and overspend', () => {
  expect(rolloverMinor('positive_and_negative', 2500)).toBe(2500);
  expect(rolloverMinor('positive_and_negative', -1500)).toBe(-1500);
});

test('default rollover mode is none', () => {
  expect(rolloverMinor(undefined, 2500)).toBe(0);
});
