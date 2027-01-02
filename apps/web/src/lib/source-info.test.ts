import { expect, test } from 'vitest';
import { resolveSourceInfo, upstreamSourceUrl } from './source-info';

const commit = '0123456789abcdef0123456789abcdef01234567';

test('links to the upstream repository when the build knows no commit', () => {
  expect(resolveSourceInfo({}, null)).toEqual({
    url: upstreamSourceUrl,
    commit: null,
    modified: false,
  });
});

test('links to the exact upstream commit for a clean checkout', () => {
  expect(resolveSourceInfo({}, { commit, modified: false })).toEqual({
    url: `${upstreamSourceUrl}/tree/${commit}`,
    commit,
    modified: false,
  });
});

test('does not claim an upstream commit matches a checkout with local changes', () => {
  expect(resolveSourceInfo({}, { commit, modified: true })).toEqual({
    url: upstreamSourceUrl,
    commit,
    modified: true,
  });
});

test('uses the source location set by whoever deploys a modified copy', () => {
  const info = resolveSourceInfo(
    { MONVRA_SOURCE_URL: 'https://git.example.com/fork/monvra' },
    { commit, modified: false },
  );

  expect(info.url).toBe('https://git.example.com/fork/monvra');
  expect(info.commit).toBe(commit);
});

test('takes the commit from the build setting when there is no checkout', () => {
  expect(resolveSourceInfo({ MONVRA_SOURCE_COMMIT: commit }, null)).toEqual({
    url: `${upstreamSourceUrl}/tree/${commit}`,
    commit,
    modified: false,
  });
});

test('treats empty build settings as unset', () => {
  expect(
    resolveSourceInfo(
      { MONVRA_SOURCE_URL: '', MONVRA_SOURCE_COMMIT: '' },
      null,
    ),
  ).toEqual({ url: upstreamSourceUrl, commit: null, modified: false });
});

test.each(['javascript:alert(1)', 'ftp://example.com/monvra', 'not a url'])(
  'refuses a source location that is not a web address: %s',
  (url) => {
    expect(() => resolveSourceInfo({ MONVRA_SOURCE_URL: url }, null)).toThrow(
      'MONVRA_SOURCE_URL',
    );
  },
);

test.each(['main', '../..', 'abc123', `${commit}/x`])(
  'refuses a commit that is not a commit hash: %s',
  (value) => {
    expect(() =>
      resolveSourceInfo({ MONVRA_SOURCE_COMMIT: value }, null),
    ).toThrow('MONVRA_SOURCE_COMMIT');
  },
);
