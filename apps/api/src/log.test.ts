import { expect, test } from 'vitest';
import { redactLogFields } from './log.js';

test('redacts tokens and credentials from log fields', () => {
  expect(
    redactLogFields({
      authorization: 'Bearer secret-token',
      password: 'hunter2',
      path: '/health',
    }),
  ).toEqual({
    authorization: '[redacted]',
    password: '[redacted]',
    path: '/health',
  });
});
