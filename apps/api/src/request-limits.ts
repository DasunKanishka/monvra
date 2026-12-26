import { BlockList, isIP } from 'node:net';
import type { MiddlewareHandler } from 'hono';
import type { Pool } from 'pg';
import type { MonvraAuth } from './auth.js';
import { jsonError } from './errors.js';

const MiB = 1024 * 1024;

function normalizeIp(value: string | undefined | null): string | null {
  if (!value) return null;
  const ip = value.trim();
  if (ip.includes('%') || !isIP(ip)) return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped?.[1] && isIP(mapped[1]) === 4) return mapped[1];
  return ip.toLowerCase();
}

function parseProxy(value: string) {
  const parts = value.trim().split('/');
  if (parts.length > 2) return null;
  const raw = parts[0] ?? '';
  const ip = normalizeIp(raw);
  if (!ip) return null;
  const family = isIP(ip) === 4 ? 'ipv4' : 'ipv6';
  const maximum = family === 'ipv4' ? 32 : 128;
  let prefix = maximum;
  if (parts.length === 2) {
    const text = parts[1] ?? '';
    if (!/^\d{1,3}$/.test(text)) return null;
    prefix = Number(text);
    if (prefix > maximum || ip !== raw.toLowerCase()) return null;
  }
  return { ip, family, prefix } as const;
}

export function parseTrustedProxies(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  return value.split(',').map((entry) => entry.trim());
}

export function validTrustedProxies(value: string | undefined): boolean {
  return parseTrustedProxies(value).every(
    (entry) => parseProxy(entry) !== null,
  );
}

export function clientIp(
  headers: Headers,
  source: {
    remoteAddress?: string | undefined;
    trustedProxies?: string[] | undefined;
    cloudflare?: boolean | undefined;
  },
): string | null {
  if (source.cloudflare) return normalizeIp(headers.get('cf-connecting-ip'));
  const remote = normalizeIp(source.remoteAddress);
  if (!remote || !source.trustedProxies?.length) return remote;

  const proxies = new BlockList();
  for (const entry of source.trustedProxies) {
    const proxy = parseProxy(entry);
    if (proxy) proxies.addSubnet(proxy.ip, proxy.prefix, proxy.family);
  }
  const trusted = (ip: string) =>
    proxies.check(ip, isIP(ip) === 4 ? 'ipv4' : 'ipv6');
  if (!trusted(remote)) return remote;

  const forwarded = headers.get('x-forwarded-for');
  if (!forwarded) return remote;
  let current = remote;
  const chain = forwarded.split(',');
  for (let index = chain.length - 1; index >= 0; index--) {
    const ip = normalizeIp(chain[index]);
    if (!ip) return remote;
    current = ip;
    if (!trusted(ip)) return ip;
  }
  return current;
}

function expensiveOperation(method: string, path: string): boolean {
  if (
    method === 'POST' &&
    path.startsWith('/api/import/') &&
    !/^\/api\/import\/lines\/[^/]+\/keep-suggestion\/?$/.test(path)
  ) {
    return true;
  }
  return (
    (method === 'GET' || method === 'HEAD') &&
    (path.startsWith('/api/reports/') ||
      path === '/api/account/export' ||
      path === '/api/account/export/' ||
      path.startsWith('/api/export/'))
  );
}

export function requestLimits(options: {
  auth?: MonvraAuth | undefined;
  database?: Pool | undefined;
  trustedProxies?: string | undefined;
  cloudflareWorker?: boolean | undefined;
}): MiddlewareHandler {
  const trustedProxies = parseTrustedProxies(options.trustedProxies);
  return async (c, next) => {
    const request = c.req.raw;
    const path = c.req.path;
    if (path !== '/api' && !path.startsWith('/api/')) {
      await next();
      return;
    }

    const incoming = (
      c.env as
        { incoming?: { socket?: { remoteAddress?: string } } } | undefined
    )?.incoming;
    const ip = clientIp(request.headers, {
      remoteAddress: incoming?.socket?.remoteAddress,
      trustedProxies,
      cloudflare: options.cloudflareWorker,
    });
    const headers = new Headers(request.headers);
    for (const name of [
      'x-forwarded-for',
      'x-real-ip',
      'forwarded',
      'cf-connecting-ip',
      'x-monvra-client-ip',
    ]) {
      headers.delete(name);
    }
    if (ip) headers.set('x-monvra-client-ip', ip);

    const limit =
      path === '/api/import/migration' ||
      path.startsWith('/api/import/migration/')
        ? 12 * MiB
        : 2 * MiB;
    const tooLarge = () =>
      jsonError('payload_too_large', 'Request body is too large', 413);
    const declared = request.headers.get('content-length');
    if (declared !== null && Number(declared) > limit) {
      void request.body?.cancel().catch(() => {});
      return tooLarge();
    }

    const { auth, database } = options;
    if (auth && database && expensiveOperation(request.method, path)) {
      const session = await auth.api.getSession({ headers });
      if (
        session?.user.twoFactorEnabled &&
        session.session.twoFactorVerified === true
      ) {
        const result = await database.query<{
          count: number;
          retry: number;
        }>(
          `INSERT INTO operation_rate_limit AS limits ("userId", "windowStart", count)
           VALUES ($1, clock_timestamp(), 1)
           ON CONFLICT ("userId") DO UPDATE SET
             "windowStart" = CASE
               WHEN limits."windowStart" <= clock_timestamp() - interval '1 minute'
               THEN clock_timestamp() ELSE limits."windowStart" END,
             count = CASE
               WHEN limits."windowStart" <= clock_timestamp() - interval '1 minute'
               THEN 1 ELSE LEAST(limits.count + 1, 31) END
           RETURNING count,
             GREATEST(1, CEIL(EXTRACT(EPOCH FROM
               ("windowStart" + interval '1 minute' - clock_timestamp()))))::int AS retry`,
          [session.user.id],
        );
        const usage = result.rows[0]!;
        if (usage.count > 30) {
          void request.body?.cancel().catch(() => {});
          const response = jsonError(
            'rate_limited',
            'Too many requests. Try again later.',
            429,
          );
          response.headers.set('Retry-After', String(usage.retry));
          return response;
        }
      }
    }

    if (request.body) {
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > limit) {
            void reader.cancel().catch(() => {});
            return tooLarge();
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const body = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
      }
      const init: RequestInit & { duplex: 'half' } = {
        headers,
        body,
        duplex: 'half',
      };
      c.req.raw = new Request(request, init);
    } else {
      c.req.raw = new Request(request, { headers });
    }
    await next();
  };
}
