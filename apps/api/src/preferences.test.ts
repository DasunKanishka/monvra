import { expect, test } from 'vitest';
import { parsePreferencesUpdate } from './preferences.js';

test('accepts documented preference defaults', () => {
  expect(
    parsePreferencesUpdate({
      name: 'Owner',
      locale: 'en',
      timeZone: 'Asia/Colombo',
      primaryCurrency: 'LKR',
    }),
  ).toEqual({
    name: 'Owner',
    locale: 'en',
    timeZone: 'Asia/Colombo',
    primaryCurrency: 'LKR',
  });
});

test('rejects unsupported locale, timezone, and currency values', () => {
  expect(
    parsePreferencesUpdate({
      name: 'Owner',
      locale: 'si',
      timeZone: 'Asia/Colombo',
      primaryCurrency: 'LKR',
    }),
  ).toBeNull();
  expect(
    parsePreferencesUpdate({
      name: 'Owner',
      locale: 'en',
      timeZone: 'Not/AZone',
      primaryCurrency: 'LKR',
    }),
  ).toBeNull();
  expect(
    parsePreferencesUpdate({
      name: 'Owner',
      locale: 'en',
      timeZone: 'Asia/Colombo',
      primaryCurrency: 'US',
    }),
  ).toBeNull();
  expect(
    parsePreferencesUpdate({
      name: 'Owner',
      locale: 'en',
      timeZone: 'Asia/Colombo',
      primaryCurrency: 'ZZZ',
    }),
  ).toBeNull();
});
