import { expect, test } from 'vitest';
import { redactLogFields, redactLogText } from './log.js';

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

test('redacts TOTP secrets, backup codes, and inline credentials', () => {
  expect(
    redactLogFields({
      totpSecret: 'JBSWY3DPEHPK3PXP',
      backupCodes: 'aaaa-bbbb',
      cookie: 'better-auth.session_token=abc',
    }),
  ).toEqual({
    totpSecret: '[redacted]',
    backupCodes: '[redacted]',
    cookie: '[redacted]',
  });
  expect(redactLogText('password=correct-horse-battery token=abc')).toBe(
    'password=[redacted] token=[redacted]',
  );
});
