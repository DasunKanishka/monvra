export type WebhookUrlInput = {
  url: string;
  allowLoopbackHttp: boolean;
};

export function webhookUrlIsAllowed(input: WebhookUrlInput): boolean {
  let parsed: URL;
  try {
    parsed = new URL(input.url);
  } catch {
    return false;
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return false;
  }

  const host = stripBrackets(parsed.hostname).toLowerCase().replace(/\.+$/, '');
  if (host === '') {
    return false;
  }

  const loopback = isLoopbackHost(host);
  if (parsed.protocol === 'http:') {
    return input.allowLoopbackHttp && loopback;
  }
  if (parsed.protocol !== 'https:') {
    return false;
  }
  if (loopback) {
    return input.allowLoopbackHttp;
  }
  return !isRefusedHost(host);
}

export function webhookRedirectIsAllowed(input: WebhookUrlInput): boolean {
  return webhookUrlIsAllowed(input);
}

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

function isLoopbackHost(host: string): boolean {
  if (host === 'localhost' || host === '::1') {
    return true;
  }
  const ipv4 = parseIpv4(host);
  return ipv4 !== null && ipv4[0] === 127;
}

function isRefusedHost(host: string): boolean {
  if (
    host === 'metadata.google.internal' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4 = parseIpv4(host);
  if (ipv4) {
    return isRefusedIpv4(ipv4);
  }
  return isRefusedIpv6(host);
}

function isRefusedIpv4(octets: readonly number[]): boolean {
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127 || (a !== undefined && a >= 224)) {
    return true;
  }
  if (
    (a === 100 && b !== undefined && b >= 64 && b <= 127) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19))
  ) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) {
    return true;
  }
  return false;
}

function isRefusedIpv6(host: string): boolean {
  if (!host.includes(':')) {
    return false;
  }
  // Only global unicast addresses are public webhook destinations.
  // Transition mechanisms can embed private IPv4 addresses.
  const [first = '', second = ''] = host.split(':');
  const prefix = Number.parseInt(first, 16);
  if (!Number.isFinite(prefix) || prefix < 0x2000 || prefix > 0x3fff) {
    return true;
  }
  return (
    prefix === 0x2002 ||
    (prefix === 0x2001 && (second === '' || Number.parseInt(second, 16) === 0))
  );
}

function parseIpv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const octets = parts.map((part) => {
    if (!/^\d{1,3}$/.test(part)) {
      return Number.NaN;
    }
    return Number(part);
  });
  if (octets.some((octet) => !Number.isInteger(octet) || octet > 255)) {
    return null;
  }
  return octets;
}
