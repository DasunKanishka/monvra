import { expect, test } from 'vitest';
import {
  defaultInvitationExpiresAt,
  invitationIsAcceptable,
} from './workspace-invitation.js';

test('an unexpired, unaccepted, unrevoked invitation is acceptable', () => {
  expect(
    invitationIsAcceptable({
      expiresAt: '2026-12-31T00:00:00.000Z',
      acceptedAt: null,
      revokedAt: null,
      now: '2026-12-25T10:00:00.000Z',
    }),
  ).toBe(true);
});

test('an expired, revoked, or already accepted invitation is refused', () => {
  expect(
    invitationIsAcceptable({
      expiresAt: '2026-12-24T00:00:00.000Z',
      acceptedAt: null,
      revokedAt: null,
      now: '2026-12-25T10:00:00.000Z',
    }),
  ).toBe(false);
  expect(
    invitationIsAcceptable({
      expiresAt: '2026-12-31T00:00:00.000Z',
      acceptedAt: null,
      revokedAt: '2026-12-25T09:00:00.000Z',
      now: '2026-12-25T10:00:00.000Z',
    }),
  ).toBe(false);
  expect(
    invitationIsAcceptable({
      expiresAt: '2026-12-31T00:00:00.000Z',
      acceptedAt: '2026-12-25T09:00:00.000Z',
      revokedAt: null,
      now: '2026-12-25T10:00:00.000Z',
    }),
  ).toBe(false);
});

test('default expiry is 7 days from creation', () => {
  expect(defaultInvitationExpiresAt('2026-12-25T10:00:00.000Z')).toBe(
    '2027-01-01T10:00:00.000Z',
  );
});
