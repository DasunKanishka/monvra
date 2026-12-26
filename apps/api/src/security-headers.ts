export function webContentSecurityPolicy(turnstileEnabled: boolean): string {
  // Source: https://developers.cloudflare.com/turnstile/reference/content-security-policy/
  const turnstile = 'https://challenges.cloudflare.com';
  return [
    "default-src 'self'",
    `script-src 'self'${turnstileEnabled ? ` ${turnstile}` : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(turnstileEnabled ? [`frame-src ${turnstile}`] : []),
  ].join('; ');
}

export function secureResponse(
  response: Response,
  options: {
    production: boolean;
    kind: 'api' | 'web';
    pathname: string;
    turnstileEnabled?: boolean;
  },
): Response {
  const result = new Response(response.body, response);
  const headers = result.headers;
  headers.set(
    'Content-Security-Policy',
    options.kind === 'web'
      ? webContentSecurityPolicy(Boolean(options.turnstileEnabled))
      : "default-src 'none'; frame-ancestors 'none'",
  );
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (options.production) {
    headers.set('Strict-Transport-Security', 'max-age=31536000');
  } else {
    headers.delete('Strict-Transport-Security');
  }
  if (options.kind === 'api') {
    headers.set('Cache-Control', 'no-store');
  } else {
    const immutable =
      options.pathname.startsWith('/assets/') &&
      (response.ok || response.status === 304) &&
      !(headers.get('content-type') ?? '').includes('text/html');
    headers.set(
      'Cache-Control',
      immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
  }
  return result;
}
