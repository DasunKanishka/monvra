import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('root package declares AGPL-3.0-or-later', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
    license: string;
  };

  expect(pkg.license).toBe('AGPL-3.0-or-later');
});
