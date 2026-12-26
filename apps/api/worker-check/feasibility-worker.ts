// Local feasibility harness only. This entry point is never deployed.
import { createRequire } from 'node:module';
import { createPostgresPersistence } from '@monvra/infra-db';
import type PDFDocument from 'pdfkit';
import { decodeActualZip } from '../src/migration-decode.js';
import { setBundledReportFonts } from '../src/report-pdf.js';
import { bundledFont } from './fonts.js';
import pg from 'pg';
import { createApp } from '../src/app.js';
import { createMemoryFileStore } from '../src/import-export.js';
import { createAuth } from '../src/auth.js';

type Env = { DATABASE_URL: string; BETTER_AUTH_SECRET: string };

// The feasibility harness shares in-memory files across sequential requests.
// Persistent database storage is introduced by a later task.
const files = createMemoryFileStore();
setBundledReportFonts(bundledFont);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname === '/__check/diagnostics') {
      const diagnostics: Record<string, string> = {};
      const check = async (name: string, action: () => unknown) => {
        try {
          await action();
          diagnostics[name] = 'ok';
        } catch (error) {
          diagnostics[name] =
            error instanceof Error
              ? `${error.name}: ${error.message}`
              : String(error);
        }
      };
      const body = (await request.json()) as { actual: string };
      await check('Actual Budget', () =>
        decodeActualZip(Buffer.from(body.actual, 'base64'), 'LKR'),
      );
      await check('PDF fonts', () => {
        const require = createRequire(import.meta.url);
        if (
          !bundledFont(
            require.resolve('@fontsource/inter/files/inter-latin-400-normal.woff'),
          )
        ) {
          throw new Error('Bundled font is missing');
        }
      });
      await check('PDF library', () => {
        const Document = createRequire(import.meta.url)(
          'pdfkit',
        ) as typeof PDFDocument;
        new Document();
      });
      return Response.json(diagnostics);
    }
    const pool = new pg.Pool({
      connectionString: env.DATABASE_URL,
      max: 3,
    });
    let queries = 0;
    const clientPrototype = pg.Client.prototype as unknown as {
      query: (...args: unknown[]) => unknown;
    };
    const original = clientPrototype.query;
    clientPrototype.query = function (...args: unknown[]) {
      queries += 1;
      return original.apply(this, args);
    };
    const start = performance.now();
    let response: Response;
    try {
      const app = createApp({
        env: { MONVRA_ENV: 'test' },
        persistence: createPostgresPersistence(pool),
        database: pool,
        files,
        auth: createAuth({
          database: pool,
          secret: env.BETTER_AUTH_SECRET,
          baseURL: 'http://127.0.0.1:8787',
          rateLimit: false,
        }),
      });
      const result = await app.fetch(request);
      response = new Response(await result.arrayBuffer(), result);
    } catch (error) {
      response = Response.json(
        {
          error:
            error instanceof Error
              ? `${error.name}: ${error.message}`
              : String(error),
        },
        { status: 500 },
      );
    } finally {
      await pool.end().catch(() => undefined);
      clientPrototype.query = original;
    }
    response.headers.set('x-check-queries', String(queries));
    response.headers.set(
      'x-check-duration',
      (performance.now() - start).toFixed(2),
    );
    return response;
  },
};
