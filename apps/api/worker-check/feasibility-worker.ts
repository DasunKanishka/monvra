// Local test harness only. Requests are handled by the deployable Worker.
import { lookup } from 'node:dns/promises';
import { createRequire } from 'node:module';
import type PDFDocument from 'pdfkit';
import pg from 'pg';
import { decodeActualZip } from '../src/migration-decode.js';
import { webhookTargetIsAllowed } from '../src/webhooks.js';
import worker from '../worker-runtime/index.js';
import { bundledFont } from '../worker-runtime/fonts.js';

type Env = Parameters<typeof worker.fetch>[1];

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
      await check('Webhook DNS', async () => {
        const records = await lookup('example.com', { all: true });
        if (records.length === 0) throw new Error('No DNS records returned');
        if (
          !(await webhookTargetIsAllowed('https://example.com/hook', false))
        ) {
          throw new Error('Public webhook destination was refused');
        }
        if (await webhookTargetIsAllowed('https://localhost/hook', false)) {
          throw new Error('Local webhook destination was allowed');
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

    let queries = 0;
    const clientPrototype = pg.Client.prototype as unknown as {
      query: (...args: unknown[]) => unknown;
    };
    const original = clientPrototype.query;
    clientPrototype.query = function (...args: unknown[]) {
      queries++;
      return original.apply(this, args);
    };
    const start = performance.now();
    try {
      const result = await worker.fetch(request, env);
      const response = new Response(result.body, result);
      response.headers.set('x-check-queries', String(queries));
      response.headers.set(
        'x-check-duration',
        (performance.now() - start).toFixed(2),
      );
      return response;
    } finally {
      clientPrototype.query = original;
    }
  },
};
