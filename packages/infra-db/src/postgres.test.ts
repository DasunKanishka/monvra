import { expect, test } from 'vitest';
import { createPostgresPersistence } from './postgres.js';

test('reports persistence up when Postgres answers', async () => {
  const persistence = createPostgresPersistence({
    query: async () => [{ '?column?': 1 }],
  });

  expect(await persistence.health()).toBe('up');
});

test('reports persistence down when Postgres fails', async () => {
  const persistence = createPostgresPersistence({
    query: async () => {
      throw new Error('connect failed');
    },
  });

  expect(await persistence.health()).toBe('down');
});
