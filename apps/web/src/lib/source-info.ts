export const upstreamSourceUrl = 'https://github.com/DasunKanishka/monvra';

export type SourceInfo = {
  url: string;
  commit: string | null;
  // True when the build ran from a checkout with uncommitted changes.
  modified: boolean;
};

type BuildSettings = {
  MONVRA_SOURCE_URL?: string | undefined;
  MONVRA_SOURCE_COMMIT?: string | undefined;
};

// AGPL section 13 obliges whoever runs a modified copy to offer the source of
// that version. The build therefore records where its own source is, and the
// link only points at an upstream commit when the checkout matched it.
export function resolveSourceInfo(
  settings: BuildSettings,
  checkout: { commit: string; modified: boolean } | null,
): SourceInfo {
  const setUrl = settings.MONVRA_SOURCE_URL || undefined;
  const setCommit = settings.MONVRA_SOURCE_COMMIT || undefined;
  if (setUrl !== undefined && !isWebAddress(setUrl)) {
    throw new Error('MONVRA_SOURCE_URL must be an http or https address');
  }
  if (setCommit !== undefined && !/^[0-9a-f]{40,64}$/.test(setCommit)) {
    throw new Error('MONVRA_SOURCE_COMMIT must be a full commit hash');
  }

  const commit = setCommit ?? checkout?.commit ?? null;
  const modified = setCommit === undefined && Boolean(checkout?.modified);
  const upstream =
    commit && !modified
      ? `${upstreamSourceUrl}/tree/${commit}`
      : upstreamSourceUrl;
  return { url: setUrl ?? upstream, commit, modified };
}

function isWebAddress(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

// Replaced with a literal by `define` in vite.config.ts. Absent under Vitest.
declare const __MONVRA_SOURCE__: SourceInfo | undefined;

export const buildSourceInfo: SourceInfo =
  typeof __MONVRA_SOURCE__ === 'undefined'
    ? resolveSourceInfo({}, null)
    : __MONVRA_SOURCE__;
