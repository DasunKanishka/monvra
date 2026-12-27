import { expect, test } from 'vitest';
import {
  postedJournalUsesRevisionCheck,
  workspaceRevisionMatches,
} from './workspace-revision.js';

test('a matching revision is accepted', () => {
  expect(workspaceRevisionMatches({ stored: 3, submitted: 3 })).toBe(true);
});

test('a stale revision is rejected', () => {
  expect(workspaceRevisionMatches({ stored: 3, submitted: 2 })).toBe(false);
  expect(workspaceRevisionMatches({ stored: 3, submitted: 4 })).toBe(false);
});

test('posted journals stay outside this revision check', () => {
  expect(postedJournalUsesRevisionCheck()).toBe(false);
});
