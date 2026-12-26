const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type InvitationAcceptInput = {
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  now: string;
};

function parseInstant(value: string): number {
  const millis = Date.parse(value);
  if (Number.isNaN(millis)) {
    throw new Error('Invitation timestamps must be ISO-8601 instants');
  }
  return millis;
}

export function invitationIsAcceptable(input: InvitationAcceptInput): boolean {
  if (input.acceptedAt !== null || input.revokedAt !== null) {
    return false;
  }
  return parseInstant(input.now) < parseInstant(input.expiresAt);
}

export function defaultInvitationExpiresAt(createdAt: string): string {
  return new Date(parseInstant(createdAt) + INVITATION_TTL_MS).toISOString();
}
