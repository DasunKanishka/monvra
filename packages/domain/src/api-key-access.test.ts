import { expect, test } from 'vitest';
import {
  apiKeyCanReadWorkspace,
  apiKeyCanWriteWorkspace,
} from './api-key-access.js';

test('a write key on a viewer membership cannot write', () => {
  expect(
    apiKeyCanWriteWorkspace({ scopes: ['ledger:write'], role: 'viewer' }),
  ).toBe(false);
  expect(
    apiKeyCanReadWorkspace({ scopes: ['ledger:write'], role: 'viewer' }),
  ).toBe(true);
});

test('a write key on an editor, administrator, or owner membership can write', () => {
  expect(
    apiKeyCanWriteWorkspace({ scopes: ['ledger:write'], role: 'editor' }),
  ).toBe(true);
  expect(
    apiKeyCanWriteWorkspace({
      scopes: ['ledger:write'],
      role: 'administrator',
    }),
  ).toBe(true);
  expect(
    apiKeyCanWriteWorkspace({ scopes: ['ledger:write'], role: 'owner' }),
  ).toBe(true);
});

test('a read key cannot write on any membership', () => {
  expect(
    apiKeyCanWriteWorkspace({ scopes: ['ledger:read'], role: 'owner' }),
  ).toBe(false);
  expect(
    apiKeyCanWriteWorkspace({ scopes: ['ledger:read'], role: 'editor' }),
  ).toBe(false);
  expect(
    apiKeyCanReadWorkspace({ scopes: ['ledger:read'], role: 'owner' }),
  ).toBe(true);
});
