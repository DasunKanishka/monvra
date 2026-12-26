export type ApiKeyScope = 'ledger:read' | 'ledger:write';

export function apiKeyCanRead(scopes: readonly ApiKeyScope[]): boolean {
  return scopes.includes('ledger:read') || scopes.includes('ledger:write');
}

export function apiKeyCanWrite(scopes: readonly ApiKeyScope[]): boolean {
  return scopes.includes('ledger:write');
}
