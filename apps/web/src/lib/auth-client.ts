import { passkeyClient } from '@better-auth/passkey/client';
import { createAuthClient } from 'better-auth/client';

type PasskeyClient = {
  signIn: {
    passkey: () => Promise<{ error?: unknown }>;
  };
  passkey: {
    addPasskey: (input?: { name?: string }) => Promise<{ error?: unknown }>;
  };
};

// Source: https://better-auth.com/docs/plugins/passkey
export const authClient = createAuthClient({
  plugins: [passkeyClient()],
}) as unknown as PasskeyClient;
