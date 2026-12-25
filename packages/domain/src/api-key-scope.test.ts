import { expect, test } from 'vitest';
import { apiKeyCanRead, apiKeyCanWrite } from './api-key-scope.js';

test('a ledger:read key can read and cannot write', () => {
  expect(apiKeyCanRead(['ledger:read'])).toBe(true);
  expect(apiKeyCanWrite(['ledger:read'])).toBe(false);
});

test('a ledger:write key can read and write', () => {
  expect(apiKeyCanRead(['ledger:write'])).toBe(true);
  expect(apiKeyCanWrite(['ledger:write'])).toBe(true);
});

test('a key with no ledger scope cannot read or write', () => {
  expect(apiKeyCanRead([])).toBe(false);
  expect(apiKeyCanWrite([])).toBe(false);
});
