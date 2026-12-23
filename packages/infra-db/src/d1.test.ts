import { expect, test } from 'vitest';
import { createD1Persistence } from './d1.js';

test('reports persistence up when D1 answers', async () => {
  const persistence = createD1Persistence({
    prepare: () => ({
      first: async () => ({ ok: 1 }),
    }),
  });

  expect(await persistence.health()).toBe('up');
});
