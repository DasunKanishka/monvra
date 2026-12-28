export const thirdPartyNoticesFile = 'third-party-notices.txt';

export type ThirdPartyPackage = {
  name: string;
  version: string;
  license: string;
  homepage?: string | undefined;
  // Contents of the licence and notice files the package ships.
  texts: string[];
};

const rule = '='.repeat(78);

// Licences such as MIT, BSD, and Apache-2.0 require their notices to travel
// with every copy. The build writes this list next to the web app, because
// the bundled JavaScript carries none of them.
export function renderThirdPartyNotices(packages: ThirdPartyPackage[]): string {
  if (packages.length === 0) throw new Error('No packages to list');
  const sorted = [...packages].sort(
    (a, b) =>
      compare(a.name, b.name) ||
      a.version.localeCompare(b.version, 'en', { numeric: true }),
  );
  const sections = sorted.map((entry) =>
    [
      rule,
      `${entry.name} ${entry.version}`,
      `Licence: ${entry.license}`,
      ...(entry.homepage ? [entry.homepage] : []),
      '',
      entry.texts.length > 0
        ? entry.texts.map((text) => text.trim()).join('\n\n')
        : `This package ships no licence file. Its declared licence is ${entry.license}.`,
      '',
    ].join('\n'),
  );
  return [
    'Third-party software distributed with Monvra',
    '',
    'Monvra includes the packages listed below. Each entry gives the licence',
    'the package declares and the licence and notice files it ships.',
    '',
    ...sections,
  ].join('\n');
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
