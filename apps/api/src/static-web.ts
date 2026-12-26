import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, sep } from 'node:path';
import { jsonError } from './errors.js';
import { withRequestLogging } from './log.js';
import { secureResponse } from './security-headers.js';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

export function withStaticWeb<Bindings = undefined>(
  api: (request: Request, bindings?: Bindings) => Response | Promise<Response>,
  root: string,
  options: { production?: boolean; turnstileEnabled?: boolean } = {},
): (request: Request, bindings?: Bindings) => Promise<Response> {
  const serve = staticHandler(api, root);
  return async (request, bindings) => {
    const pathname = new URL(request.url).pathname;
    const apiPath =
      pathname === '/api' ||
      pathname.startsWith('/api/') ||
      pathname === '/health' ||
      pathname.startsWith('/health/');
    if (apiPath) return serve(request, bindings);
    return withRequestLogging(
      () => render(request, bindings, pathname),
      'static',
    );
  };

  async function render(
    request: Request,
    bindings: Bindings | undefined,
    pathname: string,
  ): Promise<Response> {
    const response = await serve(request, bindings);
    return secureResponse(response, {
      production: Boolean(options.production),
      kind: 'web',
      pathname,
      turnstileEnabled: Boolean(options.turnstileEnabled),
    });
  }
}

function staticHandler<Bindings>(
  api: (request: Request, bindings?: Bindings) => Response | Promise<Response>,
  root: string,
): (request: Request, bindings?: Bindings) => Promise<Response> {
  return async (request, bindings) => {
    const pathname = new URL(request.url).pathname;
    if (
      pathname === '/api' ||
      pathname.startsWith('/api/') ||
      pathname === '/health' ||
      pathname.startsWith('/health/')
    ) {
      return api(request, bindings);
    }
    const missing = () => jsonError('not_found', 'Route not found', 404);
    if (request.method !== 'GET' && request.method !== 'HEAD') return missing();

    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return missing();
    }
    if (
      decoded.includes('\\') ||
      decoded.includes('\0') ||
      decoded
        .split('/')
        .some((part) => part === '..' || part === '.' || part.startsWith('.'))
    ) {
      return missing();
    }

    try {
      const base = await realpath(root);
      let file = join(base, decoded);
      let name = decoded;
      let exists = false;
      try {
        const resolved = await realpath(file);
        const inside = relative(base, resolved);
        if (
          inside === '..' ||
          inside.startsWith(`..${sep}`) ||
          isAbsolute(inside)
        ) {
          return missing();
        }
        exists = (await stat(resolved)).isFile();
        file = resolved;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      if (!exists) {
        if (
          decoded.startsWith('/assets/') ||
          decoded.startsWith('/brand/') ||
          extname(decoded)
        ) {
          return missing();
        }
        name = '/index.html';
        file = join(base, 'index.html');
      }
      const contents = await readFile(file);
      const extension = extname(name);
      return new Response(
        request.method === 'HEAD' ? null : new Uint8Array(contents),
        {
          status: 200,
          headers: {
            'Content-Type': types[extension] ?? 'application/octet-stream',
            'Content-Length': String(contents.length),
            'Cache-Control': name.startsWith('/assets/')
              ? 'public, max-age=31536000, immutable'
              : 'no-cache',
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            'Referrer-Policy': 'no-referrer',
          },
        },
      );
    } catch {
      return missing();
    }
  };
}
