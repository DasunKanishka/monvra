export function publicLedgerOpenApi() {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Monvra public ledger API',
      version: '1.0.0',
    },
    paths: {
      '/api/v1/ledger/accounts': {
        get: {
          summary: 'List ledger accounts and derived balances',
          security: [{ bearerKey: [] }],
        },
      },
      '/api/v1/ledger/categories': {
        get: {
          summary: 'List posting categories',
          security: [{ bearerKey: [] }],
        },
      },
      '/api/v1/ledger/transactions': {
        get: {
          summary: 'List posted transactions',
          security: [{ bearerKey: [] }],
        },
        post: {
          summary: 'Post a ledger transaction',
          security: [{ bearerKey: [] }],
        },
      },
      '/api/v1/ledger/transactions/{id}/reverse': {
        post: {
          summary: 'Reverse a posted transaction',
          security: [{ bearerKey: [] }],
        },
      },
    },
    components: {
      securitySchemes: {
        bearerKey: {
          type: 'http',
          scheme: 'bearer',
        },
      },
    },
  };
}
