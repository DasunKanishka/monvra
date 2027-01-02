import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { readProductionPackages } from './production-packages.ts';

let workspace: string;

beforeEach(() => {
  workspace = realpathSync(mkdtempSync(join(tmpdir(), 'monvra-notices-')));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

function write(path: string, contents: string) {
  mkdirSync(dirname(join(workspace, path)), { recursive: true });
  writeFileSync(join(workspace, path), contents);
}

function manifest(path: string, fields: Record<string, unknown>) {
  write(join(path, 'package.json'), JSON.stringify(fields));
}

// Installs a package the way pnpm does: the files live in the virtual store
// and the dependant reaches them through a symlink.
function install(
  dependant: string,
  fields: { name: string; version: string } & Record<string, unknown>,
  files: Record<string, string> = {},
): string {
  const stored = join(
    'node_modules/.pnpm',
    `${fields.name.replace('/', '+')}@${fields.version}`,
    'node_modules',
    fields.name,
  );
  manifest(stored, fields);
  for (const [file, contents] of Object.entries(files)) {
    write(join(stored, file), contents);
  }
  const link = join(workspace, dependant, 'node_modules', fields.name);
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(join(workspace, stored), link);
  return stored;
}

// Where pnpm links the dependencies and peers of an installed package.
function beside(stored: string): string {
  return dirname(dirname(stored));
}

function summary(starts: string[]) {
  return readProductionPackages(starts.map((start) => join(workspace, start)))
    .map((entry) => `${entry.name}@${entry.version} ${entry.license}`)
    .sort();
}

test('follows production dependencies through every level', () => {
  manifest('app', { name: 'app', dependencies: { direct: '1.0.0' } });
  const direct = install('app', {
    name: 'direct',
    version: '1.0.0',
    license: 'MIT',
    dependencies: { nested: '2.0.0' },
  });
  install(beside(direct), {
    name: 'nested',
    version: '2.0.0',
    license: 'ISC',
  });

  expect(summary(['app'])).toEqual(['direct@1.0.0 MIT', 'nested@2.0.0 ISC']);
});

test('leaves out development dependencies', () => {
  manifest('app', {
    name: 'app',
    dependencies: { shipped: '1.0.0' },
    devDependencies: { tooling: '1.0.0' },
  });
  install('app', { name: 'shipped', version: '1.0.0', license: 'MIT' });
  install('app', { name: 'tooling', version: '1.0.0', license: 'MIT' });

  expect(summary(['app'])).toEqual(['shipped@1.0.0 MIT']);
});

test('reads the licence and notice files a package ships', () => {
  manifest('app', { name: 'app', dependencies: { noted: '1.0.0' } });
  install(
    'app',
    {
      name: 'noted',
      version: '1.0.0',
      license: 'Apache-2.0',
      homepage: 'https://noted.example.com',
    },
    {
      'LICENSE.md': 'licence text',
      NOTICE: 'notice text',
      'index.js': 'code',
    },
  );

  expect(readProductionPackages([join(workspace, 'app')])).toEqual([
    {
      name: 'noted',
      version: '1.0.0',
      license: 'Apache-2.0',
      homepage: 'https://noted.example.com',
      texts: ['licence text', 'notice text'],
    },
  ]);
});

test('lists a package once when several packages depend on it', () => {
  manifest('app', { name: 'app', dependencies: { shared: '1.0.0' } });
  manifest('api', { name: 'api', dependencies: { shared: '1.0.0' } });
  install('app', { name: 'shared', version: '1.0.0', license: 'MIT' });
  mkdirSync(join(workspace, 'api/node_modules'), { recursive: true });
  symlinkSync(
    join(workspace, 'app/node_modules/shared'),
    join(workspace, 'api/node_modules/shared'),
  );

  expect(summary(['app', 'api'])).toEqual(['shared@1.0.0 MIT']);
});

test('lists both versions when two versions are installed', () => {
  manifest('app', {
    name: 'app',
    dependencies: { twice: '1.0.0', other: '1.0.0' },
  });
  install('app', { name: 'twice', version: '1.0.0', license: 'MIT' });
  const other = install('app', {
    name: 'other',
    version: '1.0.0',
    license: 'MIT',
    dependencies: { twice: '2.0.0' },
  });
  install(beside(other), { name: 'twice', version: '2.0.0', license: 'MIT' });

  expect(summary(['app'])).toEqual([
    'other@1.0.0 MIT',
    'twice@1.0.0 MIT',
    'twice@2.0.0 MIT',
  ]);
});

test('walks through workspace packages without listing them', () => {
  manifest('app', { name: 'app', dependencies: { '@monvra/domain': '*' } });
  manifest('packages/domain', {
    name: '@monvra/domain',
    dependencies: { inner: '1.0.0' },
  });
  mkdirSync(join(workspace, 'app/node_modules/@monvra'), { recursive: true });
  symlinkSync(
    join(workspace, 'packages/domain'),
    join(workspace, 'app/node_modules/@monvra/domain'),
  );
  install('packages/domain', {
    name: 'inner',
    version: '1.0.0',
    license: 'MIT',
  });

  expect(summary(['app'])).toEqual(['inner@1.0.0 MIT']);
});

test('skips an optional dependency that is not installed on this platform', () => {
  manifest('app', {
    name: 'app',
    dependencies: { present: '1.0.0' },
    optionalDependencies: { 'other-platform': '1.0.0' },
  });
  install('app', { name: 'present', version: '1.0.0', license: 'MIT' });

  expect(summary(['app'])).toEqual(['present@1.0.0 MIT']);
});

test('includes a peer dependency installed beside the package that asks for it', () => {
  manifest('app', { name: 'app', dependencies: { host: '1.0.0' } });
  const host = install('app', {
    name: 'host',
    version: '1.0.0',
    license: 'MIT',
    peerDependencies: { peer: '*' },
  });
  install(beside(host), { name: 'peer', version: '3.0.0', license: 'MIT' });

  expect(summary(['app'])).toEqual(['host@1.0.0 MIT', 'peer@3.0.0 MIT']);
});

test('leaves out a peer that is only present as a development tool', () => {
  manifest('app', {
    name: 'app',
    dependencies: { host: '1.0.0' },
    devDependencies: { peer: '3.0.0' },
  });
  install('app', {
    name: 'host',
    version: '1.0.0',
    license: 'MIT',
    peerDependencies: { peer: '*' },
  });
  install('app', { name: 'peer', version: '3.0.0', license: 'MIT' });
  // pnpm also links every package into a shared directory above the store.
  mkdirSync(join(workspace, 'node_modules/.pnpm/node_modules'), {
    recursive: true,
  });
  symlinkSync(
    join(workspace, 'node_modules/.pnpm/peer@3.0.0/node_modules/peer'),
    join(workspace, 'node_modules/.pnpm/node_modules/peer'),
  );

  expect(summary(['app'])).toEqual(['host@1.0.0 MIT']);
});

test('stops when a required dependency is not installed', () => {
  manifest('app', { name: 'app', dependencies: { absent: '1.0.0' } });

  expect(() => summary(['app'])).toThrow('absent');
});

test('stops when a dependency declares no licence', () => {
  manifest('app', { name: 'app', dependencies: { unclear: '1.0.0' } });
  install('app', { name: 'unclear', version: '1.0.0' });

  expect(() => summary(['app'])).toThrow('unclear@1.0.0 declares no licence');
});
