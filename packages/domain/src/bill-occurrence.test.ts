import { expect, test } from 'vitest';
import {
  linkOccurrence,
  occurrenceStatus,
  skipOccurrence,
} from './bill-occurrence.js';

test('an occurrence stays unpaid until linked or skipped', () => {
  expect(
    occurrenceStatus({
      skipped: false,
      linkedTransaction: null,
    }),
  ).toBe('unpaid');
  expect(
    occurrenceStatus({
      skipped: false,
      linkedTransaction: { id: 'txn-1', status: 'posted' },
    }),
  ).toBe('paid');
  expect(
    occurrenceStatus({
      skipped: true,
      linkedTransaction: null,
    }),
  ).toBe('skipped');
});

test('a reversed linked row returns the occurrence to unpaid', () => {
  expect(
    occurrenceStatus({
      skipped: false,
      linkedTransaction: { id: 'txn-1', status: 'reversed' },
    }),
  ).toBe('unpaid');
});

test('linking or skipping a posted occurrence writes no journal', () => {
  const linked = linkOccurrence({
    skipped: false,
    linkedTransaction: { id: 'txn-1', status: 'posted' },
  });
  expect(linked.status).toBe('paid');
  expect(linked.journal).toBeNull();
  expect(linked.balanceDeltaMinor).toBe(0);

  const skipped = skipOccurrence();
  expect(skipped.status).toBe('skipped');
  expect(skipped.journal).toBeNull();
  expect(skipped.balanceDeltaMinor).toBe(0);
});

test('rejects linking a draft or reversed transaction', () => {
  expect(() =>
    linkOccurrence({
      skipped: false,
      linkedTransaction: { id: 'txn-draft', status: 'draft' },
    }),
  ).toThrow(/posted/i);
  expect(() =>
    linkOccurrence({
      skipped: false,
      linkedTransaction: { id: 'txn-reversed', status: 'reversed' },
    }),
  ).toThrow(/posted/i);
});
