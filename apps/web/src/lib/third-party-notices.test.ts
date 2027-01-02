import { expect, test } from 'vitest';
import { renderThirdPartyNotices } from './third-party-notices';

const mit = 'MIT License\n\nCopyright (c) Example Authors\n';

test('lists each package with its version, licence, and shipped notice', () => {
  const notices = renderThirdPartyNotices([
    {
      name: 'left',
      version: '1.2.3',
      license: 'MIT',
      homepage: 'https://left.example.com',
      texts: [mit],
    },
  ]);

  expect(notices).toContain('left 1.2.3');
  expect(notices).toContain('Licence: MIT');
  expect(notices).toContain('https://left.example.com');
  expect(notices).toContain('Copyright (c) Example Authors');
});

test('keeps every notice file a package ships', () => {
  const notices = renderThirdPartyNotices([
    {
      name: 'both',
      version: '1.0.0',
      license: 'Apache-2.0',
      texts: ['Apache License text', 'NOTICE: portions by Example Authors'],
    },
  ]);

  expect(notices).toContain('Apache License text');
  expect(notices).toContain('NOTICE: portions by Example Authors');
});

test('names the declared licence when a package ships no licence file', () => {
  const notices = renderThirdPartyNotices([
    { name: 'bare', version: '0.1.0', license: 'ISC', texts: [] },
  ]);

  expect(notices).toContain('bare 0.1.0');
  expect(notices).toContain(
    'This package ships no licence file. Its declared licence is ISC.',
  );
});

test('orders packages by name and version whatever order they arrive in', () => {
  const entry = (name: string, version: string) => ({
    name,
    version,
    license: 'MIT',
    texts: [mit],
  });
  const first = renderThirdPartyNotices([
    entry('zeta', '1.0.0'),
    entry('alpha', '2.0.0'),
    entry('alpha', '1.0.0'),
  ]);
  const second = renderThirdPartyNotices([
    entry('alpha', '1.0.0'),
    entry('zeta', '1.0.0'),
    entry('alpha', '2.0.0'),
  ]);

  expect(first).toBe(second);
  expect(first.indexOf('alpha 1.0.0')).toBeLessThan(
    first.indexOf('alpha 2.0.0'),
  );
  expect(first.indexOf('alpha 2.0.0')).toBeLessThan(
    first.indexOf('zeta 1.0.0'),
  );
});

test('refuses to produce an empty list', () => {
  expect(() => renderThirdPartyNotices([])).toThrow('No packages');
});
