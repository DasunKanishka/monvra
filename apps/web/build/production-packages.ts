import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { dirname, join, sep } from 'node:path';
import type { ThirdPartyPackage } from '../src/lib/third-party-notices.ts';

type Manifest = {
  name?: string;
  version?: string;
  license?: string | { type?: string };
  licenses?: { type?: string }[];
  homepage?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

// Lists every installed package that the given workspace packages depend on
// at run time, at any depth. It reads node_modules directly: `pnpm licenses`
// needs the package store, which the Docker build does not keep.
export function readProductionPackages(starts: string[]): ThirdPartyPackage[] {
  const seen = new Set<string>();
  const found: ThirdPartyPackage[] = [];

  const visit = (directory: string) => {
    if (seen.has(directory)) return;
    seen.add(directory);
    const manifest = JSON.parse(
      readFileSync(join(directory, 'package.json'), 'utf8'),
    ) as Manifest;
    // A workspace package lives outside node_modules. Its dependencies ship,
    // but it is part of Monvra and is not third-party.
    const thirdParty = directory.includes(`${sep}node_modules${sep}`);
    if (thirdParty) found.push(describe(directory, manifest));
    for (const name of Object.keys(manifest.dependencies ?? {})) {
      const installed = locate(directory, name);
      if (!installed) {
        throw new Error(`${name}, required by ${directory}, is not installed`);
      }
      visit(installed);
    }
    // Optional dependencies are mostly binaries for other platforms.
    for (const name of Object.keys(manifest.optionalDependencies ?? {})) {
      const installed = locate(directory, name);
      if (installed) visit(installed);
    }
    // A production install also brings the peers that were resolved for a
    // package. pnpm links those beside it. Looking any higher would find the
    // shared directory that holds development tools too.
    const siblings = thirdParty
      ? join(directory, ...(manifest.name ?? '').split('/').map(() => '..'))
      : join(directory, 'node_modules');
    for (const name of Object.keys(manifest.peerDependencies ?? {})) {
      const beside = join(siblings, name);
      if (existsSync(join(beside, 'package.json'))) visit(realpathSync(beside));
    }
  };

  for (const start of starts) visit(realpathSync(start));
  return found;
}

// Node's lookup: the nearest node_modules directory that holds the package.
function locate(from: string, name: string): string | null {
  for (let directory = from; ; directory = dirname(directory)) {
    const candidate = join(directory, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) {
      return realpathSync(candidate);
    }
    if (directory === dirname(directory)) return null;
  }
}

function describe(directory: string, manifest: Manifest): ThirdPartyPackage {
  const name = manifest.name ?? directory;
  const version = manifest.version ?? 'unknown';
  const declared =
    typeof manifest.license === 'string'
      ? manifest.license
      : (manifest.license?.type ??
        manifest.licenses
          ?.map((entry) => entry.type)
          .filter(Boolean)
          .join(' OR '));
  if (!declared) {
    // CONTRIBUTING.md: a dependency with an unclear licence is not added.
    throw new Error(`${name}@${version} declares no licence`);
  }
  return {
    name,
    version,
    license: declared,
    ...(manifest.homepage ? { homepage: manifest.homepage } : {}),
    texts: readdirSync(directory)
      .filter((file) => /^(licen[sc]e|copying|notice|copyright)/i.test(file))
      .sort()
      .map((file) => join(directory, file))
      .filter((file) => statSync(file).isFile())
      .map((file) => readFileSync(file, 'utf8')),
  };
}
