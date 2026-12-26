import { jsonError } from './errors.js';

const sensitiveKey =
  /authorization|cookie|password|secret|token|credential|totp|otp|backup|payee|notes|balance|amountMinor|allocatedMinor|rolloverMinor|posting|contents|statement|rawDescription|tagName|billName|goalName|loanName|cardName|scenarioName|rateNumerator|rateDenominator|extraMinor|remainingPrincipalMinor|minimumPaymentMinor|returnBps|volatilityBps|inflationBps|startPotMinor|securityName|ticker|quantityScale|price|businessName|clientName|invoiceNote|mileagePurpose|contactNote|merchantName|displayName|ruleText|assistantQuestion|matchText|categoryName|reportTotal|incomeMinor|expenseMinor|netMinor|spentMinor|commentBody|householdName|inviteeEmail|inviteToken|workspaceName|apiKey|keyHash|signingSecret|webhookSecret/i;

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

export function redactLogText(value: string): string {
  return value.replace(
    /(password|secret|token|cookie|totp|backup(?:Codes)?|authorization)\s*[:=]\s*\S+/gi,
    '$1=[redacted]',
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

export function logRequest(fields: {
  requestId: string;
  route: string;
  status: number;
  durationMs: number;
}): void {
  logInfo('request', fields);
}

export async function withRequestLogging(
  work: () => Response | Promise<Response>,
  route: string,
): Promise<Response> {
  const requestId = crypto.randomUUID();
  const started = performance.now();
  let response: Response;
  try {
    response = await work();
  } catch {
    response = jsonError('internal_error', 'An unexpected error occurred', 500);
  }
  // The shared application already logs requests that it handles.
  if (response.headers.has('x-request-id')) return response;
  const result = new Response(response.body, response);
  result.headers.set('x-request-id', requestId);
  logRequest({
    requestId,
    route,
    status: result.status,
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  });
  return result;
}
