export type AuthUser = {
  id: string;
  email: string;
  twoFactorEnabled?: boolean | null;
};

export type AuthSession = {
  user: AuthUser;
  session: { id: string; twoFactorVerified?: boolean | null };
};

export async function getSession(): Promise<AuthSession | null> {
  const response = await fetch('/api/auth/get-session', {
    credentials: 'include',
  });
  if (!response.ok) {
    return null;
  }
  const payload = (await response.json()) as AuthSession | null;
  if (!payload?.user || !payload.session) {
    return null;
  }
  return payload;
}

export async function signOut(): Promise<void> {
  await fetch('/api/auth/sign-out', {
    method: 'POST',
    credentials: 'include',
  });
}
