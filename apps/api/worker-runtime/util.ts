export * from 'node:util';

// Cloudflare's debug logger can emit stream contents, including financial data.
export const debuglog = () => () => undefined;
