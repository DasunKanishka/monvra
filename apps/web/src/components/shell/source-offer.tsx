import { buildSourceInfo, type SourceInfo } from '../../lib/source-info';
import { thirdPartyNoticesFile } from '../../lib/third-party-notices';

export function SourceOffer({
  source = buildSourceInfo,
}: {
  source?: SourceInfo;
}) {
  return (
    <p className="text-sm text-muted">
      Monvra is free software under the GNU Affero General Public License.
      Network users can obtain the Corresponding Source at no charge from{' '}
      <a
        className="text-ink underline decoration-brass-muted underline-offset-4"
        href={source.url}
      >
        Source code
      </a>
      {source.commit ? (
        <>
          {' '}
          (version <code>{source.commit.slice(0, 12)}</code>
          {source.modified ? ', with local changes' : ''})
        </>
      ) : null}
      . It includes other free software:{' '}
      <a
        className="text-ink underline decoration-brass-muted underline-offset-4"
        href={`/${thirdPartyNoticesFile}`}
      >
        Third-party notices
      </a>
      .
    </p>
  );
}
