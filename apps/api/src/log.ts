const sensitiveKey = /authorization|cookie|password|secret|token|credential/i;

export function redactLogFields(
  fields: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [
      key,
      sensitiveKey.test(key) ? '[redacted]' : value,
    ]),
  );
}

export function logInfo(message: string, fields: Record<string, unknown> = {}) {
  console.info(
    JSON.stringify({
      level: 'info',
      message,
      ...redactLogFields(fields),
    }),
  );
}
