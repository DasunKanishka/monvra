import { createRequire } from 'node:module';

type Query = (...args: unknown[]) => unknown;
type Client = { query: Query };

const require = createRequire(
  new URL('../apps/api/package.json', import.meta.url),
);
const pg = require('pg') as { Client: { prototype: Client } };
const original = pg.Client.prototype.query;

// pg pools can finish ending before PostgreSQL observes every closed connection.
// Wait for those connections so dropping a test database does not terminate them.
pg.Client.prototype.query = function (this: Client, ...args: unknown[]) {
  const sql = args[0];
  const match =
    typeof sql === 'string'
      ? /^DROP DATABASE IF EXISTS (monvra_[a-z0-9_]+) WITH \(FORCE\)$/.exec(sql)
      : null;
  if (!match || args.length !== 1) return original.apply(this, args);

  return (async () => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const result = (await original.call(
        this,
        'SELECT 1 FROM pg_stat_activity WHERE datname = $1',
        [match[1]],
      )) as { rowCount: number | null };
      if (result.rowCount === 0) break;
      await new Promise((done) => setTimeout(done, 100));
    }
    return original.apply(this, args);
  })();
};
